"""KLA6 load generator agent:  k6s agent --controller https://controller:5600 --fingerprint SHA256:…

Runs on each load-generator machine (Windows Server, Linux or macOS). It only makes outbound HTTP
requests to the controller, so no inbound firewall rule is needed. The first start generates an
identity (id + secret) and waits until someone approves the agent in the controller's web app.

For each run the controller sends the generated k6 script and this agent's execution segment.
The agent starts k6 paused (VUs initialised), reports "ready", resumes k6 at the controller's start
time, streams per-second aggregated metrics, and deletes the run files afterwards. Secret variables
arrive separately from the script and are only kept in memory / in k6's process environment.
"""
import http.client
import io
import json
import os
import platform
import secrets
import shutil
import socket
import ssl
import sys
import threading
import time
import urllib.error
from datetime import datetime
from urllib.parse import urlsplit

from . import k6proc
from .masking import Masker
from .runner import k6_cmd, k6_info
from .tls import fingerprint_der, normalize_fingerprint

try:
    import psutil
except ImportError:  # optional
    psutil = None

from .version import __version__ as AGENT_VERSION
POLL_SECS = 1.0
TRACKED = ("http_req_duration", "http_req_failed", "checks", "vus", "dropped_iterations")


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


class PinError(urllib.error.URLError):
    """The controller presented a certificate other than the pinned one: never send it anything."""


class Client:
    """Keep-alive HTTP(S) client, one connection per thread. With a pinned fingerprint the controller's
    certificate is checked on every new connection before any request (agent secret, metrics) is sent."""

    def __init__(self, base, ident, pin=None):
        self.base = base.rstrip("/")
        u = urlsplit(self.base)
        if u.scheme not in ("http", "https") or not u.hostname:
            raise ValueError("--controller must look like https://controller-name:5600")
        self.https = u.scheme == "https"
        self.host, self.port = u.hostname, u.port or (443 if self.https else 80)
        self.prefix = u.path.rstrip("/")
        self.ident = ident
        self.pin = pin
        self.local = threading.local()
        self.offset = 0.0  # local clock minus controller clock, seconds

    def _connect(self, timeout):
        if not self.https:
            return http.client.HTTPConnection(self.host, self.port, timeout=timeout)
        if self.pin:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE  # trust comes from the fingerprint check below, not from a CA
        else:
            ctx = ssl.create_default_context()  # certificate from a CA the machine trusts
        ctx.minimum_version = ssl.TLSVersion.TLSv1_2
        c = http.client.HTTPSConnection(self.host, self.port, timeout=timeout, context=ctx)
        try:
            c.connect()
        except ssl.SSLCertVerificationError as e:
            c.close()
            raise urllib.error.URLError(f"certificate not trusted ({e.verify_message}); the controller probably uses its "
                                        f"self-signed certificate: start the agent with --fingerprint <value shown by the controller>")
        if self.pin:
            got = fingerprint_der(c.sock.getpeercert(binary_form=True))
            if got != self.pin:
                c.close()
                raise PinError(f"controller certificate fingerprint {got} does not match the pinned {self.pin}. "
                               f"If the controller's certificate was replaced on purpose, restart the agent with the new --fingerprint.")
        return c

    def _request(self, path, data, timeout):
        for attempt in (0, 1):
            c = getattr(self.local, "conn", None)
            if c is None:
                c = self.local.conn = self._connect(timeout)
            c.timeout = timeout
            if c.sock is not None:
                c.sock.settimeout(timeout)
            try:
                c.request("POST", self.prefix + path, body=data, headers={
                    "Content-Type": "application/json", "X-Agent-Id": self.ident["id"], "X-Agent-Secret": self.ident["secret"]})
                r = c.getresponse()
                raw = r.read()
                return r.status, raw
            except (http.client.HTTPException, OSError) as e:
                c.close()
                self.local.conn = None
                if attempt or isinstance(e, ssl.SSLError):
                    raise urllib.error.URLError(e)
                # a kept-alive connection the server closed: reconnect once

    def call(self, path, body, timeout=15):
        data = json.dumps(body).encode("utf-8")
        t0 = time.time()
        status, raw = self._request(path, data, timeout)
        t1 = time.time()
        if status >= 400:
            raise urllib.error.HTTPError(self.base + path, status, "HTTP " + str(status), {}, io.BytesIO(raw))
        out = json.loads(raw.decode("utf-8") or "{}")
        if isinstance(out.get("serverTime"), (int, float)) and t1 - t0 < 1.0:
            # NTP-style estimate: the controller stamped its clock roughly halfway through the round trip
            self.offset = (t0 + t1) / 2 - out["serverTime"]
        return out


class Job:
    """One run on this agent: a paused k6 process, its metric tail and the batch uploader."""

    def __init__(self, agent, cmd):
        self.agent = agent
        self.run_id = cmd["runId"]
        self.segment = cmd["segment"]
        self.sequence = cmd["sequence"]
        self.dir = os.path.join(agent.workdir, "runs", self.run_id)
        os.makedirs(self.dir, exist_ok=True)
        with open(os.path.join(self.dir, "script.js"), "w", encoding="utf-8") as f:
            f.write(cmd["script"])
        self.secrets = dict(cmd.get("secrets") or {})  # memory only — never written to disk
        self.masker = Masker(self.secrets.values())
        self.port = k6proc.free_port()
        self.proc = None
        self.lock = threading.Lock()
        self.buf = self._empty()
        self.seq = 0
        self.unsent = []
        self.finished = False
        self.cancelled = False
        self.stderr_tail = []

    @staticmethod
    def _empty():
        return {"vus": {}, "sys": {}, "dropped": 0, "reqs": {}, "console": [], "phases": []}

    # ------------------------------------------------------------- control --
    def prepare(self):
        cmd = k6_cmd("script.js", ["--out", "json=metrics.json", "--address", f"127.0.0.1:{self.port}", "--paused",
                                   "--execution-segment", self.segment, "--execution-segment-sequence", self.sequence])
        env = dict(os.environ, K6_NO_USAGE_REPORT="true", K6_NO_COLOR="true", **self.secrets)
        self.proc = k6proc.popen(cmd, self.dir, env)
        env = None
        threading.Thread(target=self._read_logs, args=(self.proc.stderr,), daemon=True).start()
        threading.Thread(target=self._read_logs, args=(self.proc.stdout,), daemon=True).start()
        threading.Thread(target=self._tail_metrics, daemon=True).start()
        threading.Thread(target=self._uploader, daemon=True).start()
        if psutil:
            threading.Thread(target=self._sample_sys, daemon=True).start()
        ok, msg = k6proc.wait_paused(self.port, self.proc)
        if not ok:
            tail = " | ".join(self.stderr_tail[-5:])
            self.agent.event(self.run_id, {"type": "error", "error": f"{msg}{': ' + tail if tail else ''}"})
            self._cleanup_later()
            return
        log(f"run {self.run_id}: k6 initialised (segment {self.segment}), waiting for start")
        self.agent.event(self.run_id, {"type": "ready"})
        threading.Thread(target=self._wait_exit, daemon=True).start()

    def start_at(self, at):
        local = at + self.agent.client.offset
        delay = local - time.time()
        if delay > 0:
            time.sleep(delay)
        try:
            k6proc.resume(self.port)
        except Exception as e:  # noqa: BLE001
            self.agent.event(self.run_id, {"type": "error", "error": f"could not start k6: {e}"})
            return
        log(f"run {self.run_id}: started ({(time.time() - local) * 1000:+.0f} ms vs. schedule)")
        self.agent.event(self.run_id, {"type": "started"})

    def stop(self):
        log(f"run {self.run_id}: stop requested")
        k6proc.stop(self.proc, self.port)

    def cancel(self):
        self.cancelled = True
        k6proc.stop(self.proc, self.port, grace=2)

    def _wait_exit(self):
        code = self.proc.wait()
        time.sleep(1.0)  # let the tail read the last lines
        self.finished = True
        time.sleep(POLL_SECS * 1.5)  # final upload
        self._flush_until_empty()
        self.agent.event(self.run_id, {"type": "cancelled" if self.cancelled else "done", "exitCode": code})
        log(f"run {self.run_id}: finished (k6 exit code {code})")
        self._cleanup_later()

    def _cleanup_later(self):
        def go():
            time.sleep(1)
            if self.proc and self.proc.poll() is None:
                self.proc.kill()
                time.sleep(1)
            shutil.rmtree(self.dir, ignore_errors=True)  # script and metrics may hold request data
            self.secrets.clear()
            self.agent.job_done(self)
        threading.Thread(target=go, daemon=True).start()

    # ------------------------------------------------------------ metrics --
    def _sec(self, iso):
        try:
            t = datetime.fromisoformat(iso).timestamp()
        except ValueError:
            t = time.time()
        return int(t - self.agent.client.offset)  # controller time

    def _read_logs(self, stream):
        for line in stream:
            line = self.masker.text(line.rstrip("\n"))
            if not line:
                continue
            try:
                o = json.loads(line)
                msg, level = o.get("msg", ""), o.get("level", "info")
                if o.get("error"):  # k6 puts the cause in a separate field, e.g. "Request Failed" + error="request timeout"
                    msg = f"{msg}: {o['error']}"
            except json.JSONDecodeError:
                msg, level = line, "info"
            with self.lock:
                if msg.startswith("__K6S__"):
                    try:
                        data = json.loads(msg[7:])
                    except json.JSONDecodeError:
                        continue
                    if data.get("t") == "phase":
                        data.pop("reqHeaders", None)
                        self.buf["phases"].append(data)
                    continue
                self.stderr_tail = (self.stderr_tail + [msg])[-20:]
                if len(self.buf["console"]) < 200:
                    self.buf["console"].append({"level": level, "msg": msg, "time": time.time() - self.agent.client.offset})

    def _tail_metrics(self):
        path = os.path.join(self.dir, "metrics.json")
        while not os.path.exists(path):
            if self.finished or (self.proc and self.proc.poll() is not None):
                time.sleep(0.5)
                if not os.path.exists(path):
                    return
            time.sleep(0.2)
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            buf = ""
            while True:
                chunk = f.readline()
                if not chunk:
                    if self.finished:
                        break
                    time.sleep(0.2)
                    continue
                buf += chunk
                if not buf.endswith("\n"):
                    continue
                line, buf = buf, ""
                if not line.startswith('{"metric":"'):
                    continue
                name = line[11:line.index('"', 11)]
                if name not in TRACKED:
                    continue
                try:
                    o = json.loads(line)
                except json.JSONDecodeError:
                    continue
                self._add(name, o["data"])

    def _add(self, name, d):
        sec = self._sec(d["time"])
        v = d["value"]
        tags = d.get("tags") or {}
        with self.lock:
            b = self.buf
            if name == "vus":
                b["vus"][sec] = max(b["vus"].get(sec, 0), int(v))
                return
            if name == "dropped_iterations":
                b["dropped"] += int(v)
                return
            rid = tags.get("rid")
            if rid is None or rid == "sendRequest" or ":" in rid:
                return
            m = b["reqs"].setdefault(rid, {}).setdefault(sec, {"d": [], "e": {}, "c": {}})
            if name == "http_req_duration":
                m["d"].append(round(v, 2))
            elif name == "http_req_failed":
                if v:
                    key = (tags.get("status", ""), self.masker.text(tags.get("error", "")) or f"HTTP {tags.get('status', '')}")
                    m["e"][key] = m["e"].get(key, 0) + 1
            elif name == "checks":
                c = m["c"].setdefault(tags.get("check", ""), [0, 0])
                c[0 if v else 1] += 1

    def _sample_sys(self):
        psutil.cpu_percent(interval=None)
        while self.proc and self.proc.poll() is None:
            time.sleep(1)
            sec = int(time.time() - self.agent.client.offset)
            with self.lock:
                self.buf["sys"][sec] = {"cpu": psutil.cpu_percent(interval=None), "mem": psutil.virtual_memory().percent}

    def _take(self):
        with self.lock:
            b, self.buf = self.buf, self._empty()
        if not (b["vus"] or b["sys"] or b["dropped"] or b["reqs"] or b["console"] or b["phases"]):
            return None
        reqs = {}
        for rid, secs in b["reqs"].items():
            reqs[rid] = {str(sec): {"d": m["d"], "e": [[k[0], k[1], n] for k, n in m["e"].items()],
                                    "c": [[k, c[0], c[1]] for k, c in m["c"].items()]} for sec, m in secs.items()}
        self.seq += 1
        return {"seq": self.seq, "data": {"vus": {str(k): v for k, v in b["vus"].items()},
                                          "sys": {str(k): v for k, v in b["sys"].items()},
                                          "dropped": b["dropped"], "reqs": reqs, "console": b["console"], "phases": b["phases"]}}

    def _send_pending(self):
        nxt = self._take()
        if nxt:
            self.unsent.append(nxt)
        while self.unsent:
            try:
                self.agent.client.call(f"/agent/api/runs/{self.run_id}/batch", self.unsent[0])
                self.unsent.pop(0)
            except urllib.error.HTTPError as e:
                if e.code in (401, 403, 410):  # run no longer active on the controller: nothing to deliver to
                    self.unsent.clear()
                    return True
                log(f"run {self.run_id}: upload failed (HTTP {e.code}); keeping {len(self.unsent)} batch(es) for retry")
                return False
            except (urllib.error.URLError, OSError, ValueError) as e:
                log(f"run {self.run_id}: upload failed ({e}); keeping {len(self.unsent)} batch(es) for retry")
                return False
        return True

    def _uploader(self):
        while not self.finished:
            time.sleep(POLL_SECS)
            self._send_pending()

    def _flush_until_empty(self):
        for _ in range(30):
            if self._send_pending() and not self.unsent:
                return
            time.sleep(1)


class Agent:
    def __init__(self, controller, name=None, workdir=None, fingerprint=None):
        self.workdir = os.path.abspath(workdir or os.path.join(os.getcwd(), "agent-data"))
        os.makedirs(self.workdir, exist_ok=True)
        self._wipe_leftovers()
        self.name = name or socket.gethostname()
        self._version_warned = False
        self.ident = self._identity(controller)
        pin = normalize_fingerprint(fingerprint) if fingerprint else None
        if pin and self.ident.get("fingerprint") != pin:
            self.ident["fingerprint"] = pin  # remembered: later starts do not need --fingerprint
            self._save_identity()
        self.client = Client(controller, self.ident, self.ident.get("fingerprint") if controller.lower().startswith("https://") else None)
        self.job = None
        self.lock = threading.Lock()

    def _wipe_leftovers(self):
        """Run folders left behind by a crash or power loss: their run is over, and they may hold request data."""
        runs = os.path.join(self.workdir, "runs")
        if os.path.isdir(runs):
            left = os.listdir(runs)
            if left:
                log(f"removing {len(left)} leftover run folder(s) from a previous session")
            shutil.rmtree(runs, ignore_errors=True)

    def _identity(self, controller):
        p = os.path.join(self.workdir, "agent.json")
        try:
            with open(p, encoding="utf-8") as f:
                ident = json.load(f)
            if ident.get("id") and ident.get("secret"):
                return ident
        except (FileNotFoundError, json.JSONDecodeError):
            pass
        self.ident = {"id": "ag_" + secrets.token_hex(6), "secret": secrets.token_urlsafe(32), "controller": controller}
        self._save_identity()
        return self.ident

    def _save_identity(self):
        p = os.path.join(self.workdir, "agent.json")
        with open(p, "w", encoding="utf-8") as f:
            json.dump(self.ident, f, indent=1)
        try:
            os.chmod(p, 0o600)
        except OSError:
            pass

    def info(self):
        k = k6_info()
        return {"host": socket.gethostname(), "os": platform.platform(), "cpus": os.cpu_count(),
                "memGb": round(psutil.virtual_memory().total / 2 ** 30, 1) if psutil else None,
                "k6": (k.get("version") or "").split(" (")[0] or None, "agent": AGENT_VERSION,
                "python": platform.python_version()}

    def event(self, run_id, body):
        for attempt in range(10):
            try:
                self.client.call(f"/agent/api/runs/{run_id}/event", body)
                return
            except (urllib.error.URLError, OSError, ValueError) as e:
                log(f"event {body.get('type')} failed ({e}), retrying")
                time.sleep(min(5, 1 + attempt))

    def job_done(self, job):
        with self.lock:
            if self.job is job:
                self.job = None

    def handle(self, cmd):
        c = cmd.get("cmd")
        with self.lock:
            job = self.job
        if c == "prepare":
            if job is not None:
                self.event(cmd["runId"], {"type": "error", "error": f"busy with run {job.run_id}"})
                return
            log(f"run {cmd['runId']}: preparing segment {cmd['segment']}")
            job = Job(self, cmd)
            with self.lock:
                self.job = job
            threading.Thread(target=job.prepare, daemon=True).start()
            return
        if not job or job.run_id != cmd.get("runId"):
            return
        if c == "start":
            threading.Thread(target=job.start_at, args=(float(cmd["at"]),), daemon=True).start()
        elif c == "stop":
            job.stop()
        elif c == "cancel":
            job.cancel()

    def register(self):
        """hello until approved. Returns when the controller has approved this agent."""
        shown = None
        while True:
            try:
                out = self.client.call("/agent/api/hello", {"id": self.ident["id"], "secret": self.ident["secret"],
                                                            "name": self.name, "info": self.info(), "time": time.time()})
                st = out.get("status")
                cv = out.get("controllerVersion") or "an older version"
                if cv != AGENT_VERSION and not self._version_warned:
                    self._version_warned = True
                    log(f"warning: the controller runs KLA6 {cv}, this agent runs {AGENT_VERSION}. Install the same release on both.")
            except urllib.error.HTTPError as e:
                try:
                    st = "http-" + str(e.code) + ": " + json.loads(e.read().decode()).get("error", "")
                except Exception:  # noqa: BLE001
                    st = f"http-{e.code}"
            except (urllib.error.URLError, OSError, ValueError) as e:
                st = f"unreachable ({getattr(e, 'reason', e)})"
            if st == "approved":
                log(f"approved by the controller — ready for runs (clock offset {self.client.offset * 1000:+.0f} ms)")
                return
            if st != shown:
                if st == "pending":
                    log(f"waiting for approval: open the controller → Load generators → approve '{self.name}' ({self.ident['id']})")
                elif st == "rejected":
                    log("this agent was rejected by the controller")
                else:
                    log(f"controller {self.client.base}: {st}")
                shown = st
            time.sleep(3)

    def loop(self):
        self.register()
        fails = 0
        while True:
            try:
                state = {"runId": self.job.run_id} if self.job else {}
                out = self.client.call("/agent/api/poll", {"time": time.time(), "state": state})
                fails = 0
                if out.get("status") != "approved":
                    log(f"controller says: {out.get('status')}")
                    self.register()
                    continue
                for cmd in out.get("commands") or []:
                    self.handle(cmd)
            except urllib.error.HTTPError as e:
                if e.code == 401:
                    log("controller no longer knows this agent (removed?) — registering again")
                    self.register()
                    continue
                fails += 1
            except (urllib.error.URLError, OSError, ValueError) as e:
                fails += 1
                if fails in (1, 10) or fails % 60 == 0:
                    log(f"controller unreachable ({getattr(e, 'reason', e)}); retrying")
            time.sleep(POLL_SECS)


def main(controller, name=None, workdir=None, fingerprint=None):
    k = k6_info()
    if not k.get("path"):
        print("error: k6 not found. Install k6 (Windows: winget install k6 --source winget) or put k6.exe in .\\bin", file=sys.stderr)
        sys.exit(2)
    try:
        a = Agent(controller, name, workdir, fingerprint)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        sys.exit(2)
    log(f"KLA6 {AGENT_VERSION} agent '{a.name}' ({a.ident['id']}) · {k.get('version', '').split(' (')[0]} · controller {controller}")
    c = a.client
    if c.https:
        log(f"HTTPS, certificate pinned to {c.pin}" if c.pin else "HTTPS, certificate verified by the system CA store")
    elif c.host not in ("127.0.0.1", "localhost", "::1"):
        log("WARNING: plain HTTP — the agent secret, scripts and secret variables travel unencrypted. Use https:// and --fingerprint.")
    log(f"identity: {os.path.join(a.workdir, 'agent.json')} (keep it private; delete it to register as a new agent)")
    import signal

    def on_term(signum, frame):  # service stop / taskkill / SIGTERM: never leave k6 running on its own
        raise KeyboardInterrupt
    for sig in ("SIGTERM", "SIGBREAK"):
        if hasattr(signal, sig):
            signal.signal(getattr(signal, sig), on_term)
    try:
        a.loop()
    except KeyboardInterrupt:
        if a.job:
            log(f"stopping k6 of run {a.job.run_id} before exiting")
            a.job.cancel()
            if a.job.proc:
                try:
                    a.job.proc.wait(timeout=5)
                except Exception:  # noqa: BLE001
                    a.job.proc.kill()
            shutil.rmtree(a.job.dir, ignore_errors=True)
        log("agent stopped")
