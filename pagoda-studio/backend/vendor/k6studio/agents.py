"""Controller side of distributed load tests: the agent registry and distributed runs.

Protocol (always started by the agent, so agent machines need no inbound firewall rule):

  POST /agent/api/hello              register / re-introduce itself (id + secret it generated)
  POST /agent/api/poll               every second: heartbeat + clock sample, returns queued commands
  POST /agent/api/runs/<id>/batch    every second while running: pre-aggregated metrics
  POST /agent/api/runs/<id>/event    ready | started | done | error

Commands sent to agents: prepare (script + execution segment), start (wall-clock time), stop, cancel.
A new agent stays "pending" until a user approves it in the web app.
"""
import hashlib
import hmac
import os
import threading
import time
from fractions import Fraction

from . import store
from .version import __version__
from .runner import ACTIVE, Agg, Run, select_requests

ONLINE_SECS = 10        # agent counts as online when it polled within this many seconds
LOST_SECS = 15          # a running agent silent for this long is marked lost (agents poll every second)
PREPARE_TIMEOUT = 300   # VU initialisation of big tests can take a while
START_DELAY = 3.0       # seconds between "all ready" and the synchronized start
MAX_PENDING = 50

_lock = threading.RLock()
_live = {}  # agent id -> {"lastSeen", "offset", "rtt", "commands": [], "addr", "runId"}


def _path():
    return os.path.join(store.DATA_DIR, "agents.json")


def _load():
    return store.read_json(_path(), {}) or {}


def _save(d):
    store.write_json(_path(), d)


def _hash(secret):
    return hashlib.sha256(("k6s-agent:" + (secret or "")).encode()).hexdigest()


def _live_of(aid):
    lv = _live.get(aid)
    if lv is None:
        lv = _live[aid] = {"lastSeen": 0, "offset": 0.0, "commands": [], "addr": None, "runId": None}
    return lv


# ---------------------------------------------------------------- registry --
_warned_version = {}


def hello(body, addr):
    """Register a new agent (pending) or re-authenticate a known one. Returns (status_code, payload)."""
    aid, secret = str(body.get("id") or ""), str(body.get("secret") or "")
    if not (8 <= len(aid) <= 64) or len(secret) < 32:
        return 400, {"error": "invalid agent identity"}
    with _lock:
        d = _load()
        a = d.get(aid)
        if a is None:
            if sum(1 for x in d.values() if x["status"] == "pending") >= MAX_PENDING:
                return 429, {"error": "too many pending agents"}
            a = d[aid] = {"id": aid, "name": (body.get("name") or aid)[:80], "secretHash": _hash(secret),
                          "status": "pending", "createdAt": time.time()}
        elif not hmac.compare_digest(a["secretHash"], _hash(secret)):
            return 403, {"error": "agent secret does not match — remove the agent in the controller and register again"}
        a["info"] = body.get("info") or {}
        a["name"] = (body.get("name") or a["name"])[:80]
        theirs = str(a["info"].get("agent") or "unknown")
        if theirs != __version__ and _warned_version.get(aid) != theirs:
            _warned_version[aid] = theirs
            print(f"warning: agent '{a['name']}' runs KLA6 {theirs}, this controller runs {__version__}. "
                  f"Install the same release on every agent.", flush=True)
        a["addr"] = addr
        _save(d)
        lv = _live_of(aid)
        lv["lastSeen"], lv["addr"] = time.time(), addr
        return 200, {"status": a["status"], "serverTime": time.time(), "controllerVersion": __version__}


def authenticate(headers):
    """Agent from X-Agent-Id / X-Agent-Secret headers, or None. Pending agents authenticate but cannot work."""
    aid, secret = headers.get("X-Agent-Id", ""), headers.get("X-Agent-Secret", "")
    if not aid or not secret:
        return None
    a = _load().get(aid)
    if not a or not hmac.compare_digest(a["secretHash"], _hash(secret)):
        return None
    return a


def poll(agent, body):
    """Heartbeat. Records the agent's clock offset and hands over queued commands."""
    now = time.time()
    with _lock:
        lv = _live_of(agent["id"])
        lv["lastSeen"] = now
        t = body.get("time")
        if isinstance(t, (int, float)):
            # One-way estimate; on a LAN the request latency is a few ms. Smoothed to ignore jitter.
            off = float(t) - now
            lv["offset"] = off if not lv.get("offsetSamples") else lv["offset"] * 0.8 + off * 0.2
            lv["offsetSamples"] = lv.get("offsetSamples", 0) + 1
        lv["state"] = body.get("state") or {}
        if agent["status"] != "approved":
            return {"status": agent["status"], "commands": [], "serverTime": now}
        cmds, lv["commands"] = lv["commands"], []
        return {"status": "approved", "commands": cmds, "serverTime": now}


def send(aid, cmd):
    with _lock:
        _live_of(aid)["commands"].append(cmd)


def list_agents():
    now = time.time()
    out = []
    with _lock:
        for a in _load().values():
            lv = _live.get(a["id"]) or {}
            seen = lv.get("lastSeen", 0)
            out.append({"id": a["id"], "name": a["name"], "status": a["status"], "info": a.get("info") or {},
                        "addr": a.get("addr"), "createdAt": a.get("createdAt"), "lastSeen": seen or None,
                        "online": now - seen < ONLINE_SECS, "clockOffsetMs": round(lv.get("offset", 0) * 1000),
                        "runId": lv.get("runId")})
    out.sort(key=lambda x: (x["status"] != "pending", x["name"].lower()))
    return out


def approve(aid, user=None):
    with _lock:
        d = _load()
        if aid not in d:
            return False
        d[aid]["status"] = "approved"
        d[aid]["approvedBy"], d[aid]["approvedAt"] = user, time.time()
        _save(d)
        return True


def rename(aid, name):
    with _lock:
        d = _load()
        if aid not in d or not (name or "").strip():
            return False
        d[aid]["name"] = name.strip()[:80]
        _save(d)
        return True


def remove(aid):
    with _lock:
        d = _load()
        if aid not in d:
            return False
        del d[aid]
        _save(d)
        lv = _live.pop(aid, None)
        if lv and lv.get("runId") and lv["runId"] in ACTIVE:
            ACTIVE[lv["runId"]].agent_lost(aid, "agent was removed")
        return True


def segments(n):
    """Equal execution segments for n agents: (['0:1/n', ...], '0,1/n,...,1')."""
    pts = [Fraction(i, n) for i in range(n + 1)]
    fmt = lambda f: str(f.numerator) if f.denominator == 1 else f"{f.numerator}/{f.denominator}"  # noqa: E731
    return [f"{fmt(a)}:{fmt(b)}" for a, b in zip(pts, pts[1:])], ",".join(fmt(p) for p in pts)


# --------------------------------------------------------- distributed run --
class DistRun(Run):
    """A performance run whose load is split over several agents; metrics are merged here."""

    def __init__(self, collection, cfg, env, data_rows, agent_ids):
        super().__init__(collection, cfg, env, data_rows)
        known = {a["id"]: a for a in list_agents()}
        segs, seq = segments(len(agent_ids))
        self.seq = seq
        self.agents = {}
        for i, aid in enumerate(agent_ids):
            a = known[aid]
            self.agents[aid] = {"id": aid, "name": a["name"], "segment": segs[i], "status": "waiting", "error": None,
                                "exitCode": None, "requests": 0, "host": (a.get("info") or {}).get("host"),
                                "version": (a.get("info") or {}).get("agent")}
        self.agent_vus = {aid: {} for aid in agent_ids}
        self.agent_sys = {aid: {} for aid in agent_ids}
        self.batches = {aid: -1 for aid in agent_ids}
        self.meta["runOn"] = "agents"
        self.meta["agents"] = [dict(v) for v in self.agents.values()]
        self.save_meta()

    # ------------------------------------------------------------ lifecycle --
    def start(self):
        self.meta["status"] = "preparing"
        self.meta["command"] = f"distributed over {len(self.agents)} load generators (execution-segment-sequence {self.seq})"
        self.save_meta()
        ACTIVE[self.id] = self
        with _lock:
            for aid, ag in self.agents.items():
                _live_of(aid)["runId"] = self.id
                ag["status"] = "preparing"
                # secrets travel in the command (over TLS), separate from the script; the agent keeps them in memory
                # and hands them to k6 as process environment variables
                send(aid, {"cmd": "prepare", "runId": self.id, "script": self.script, "segment": ag["segment"],
                           "sequence": self.seq, "secrets": self.secret_env})
        threading.Thread(target=self._coordinate, daemon=True).start()
        return self

    def _set_agent(self, aid, **kw):
        with self.lock:
            self.agents[aid].update(kw)
            self.meta["agents"] = [dict(v) for v in self.agents.values()]

    def _coordinate(self):
        # 1) wait until every agent has k6 initialised and paused
        t0 = time.time()
        while not self.stopped:
            st = [a["status"] for a in self.agents.values()]
            if any(s in ("error", "lost") for s in st):
                bad = [a for a in self.agents.values() if a["status"] in ("error", "lost")]
                self._abort_all(f"{bad[0]['name']}: {bad[0]['error'] or bad[0]['status']}")
                return
            if all(s == "ready" for s in st):
                break
            if time.time() - t0 > PREPARE_TIMEOUT:
                slow = [a["name"] for a in self.agents.values() if a["status"] != "ready"]
                self._abort_all("timed out preparing on " + ", ".join(slow))
                return
            self._check_lost()
            time.sleep(0.3)
        if self.stopped:
            self._abort_all(None)
            return
        # 2) synchronized start at a controller wall-clock time; each agent converts it with its own clock offset
        at = time.time() + START_DELAY
        for aid in self.agents:
            send(aid, {"cmd": "start", "runId": self.id, "at": at})
        with self.lock:
            self.meta["status"] = "running"
            self.meta["startedAt"] = at
        self.save_meta()
        # 3) wait for every agent to finish (or to be lost)
        while True:
            st = [a["status"] for a in self.agents.values()]
            if all(s in ("done", "error", "lost", "cancelled") for s in st):
                break
            self._check_lost()
            time.sleep(0.5)
        self._finish()

    def _check_lost(self):
        now = time.time()
        for aid, ag in self.agents.items():
            if ag["status"] in ("done", "error", "lost", "cancelled"):
                continue
            seen = (_live.get(aid) or {}).get("lastSeen", 0)
            if now - seen > LOST_SECS:
                self.agent_lost(aid, f"no contact for {LOST_SECS}s")

    def agent_lost(self, aid, why):
        self._set_agent(aid, status="lost", error=why)
        with self.lock:
            self.console.append({"level": "error", "msg": f"[{self.agents[aid]['name']}] lost: {why} — its share of the load is missing from here on", "time": time.time()})

    def _abort_all(self, error):
        for aid in self.agents:
            send(aid, {"cmd": "cancel", "runId": self.id})
        with self.lock:
            self.meta["error"] = error
            self.meta["status"] = "terminated" if error is None else "failed"
            self.meta["endedAt"] = time.time()
        self._release()
        store.write_json(os.path.join(self.dir, "report.json"), self.snapshot(full=True))
        self.save_meta()
        ACTIVE.pop(self.id, None)

    def _release(self):
        with _lock:
            for aid in self.agents:
                lv = _live.get(aid)
                if lv and lv.get("runId") == self.id:
                    lv["runId"] = None

    def _finish(self):
        time.sleep(1.5)  # last metric batches
        with self.lock:
            st = [a["status"] for a in self.agents.values()]
            self.meta["endedAt"] = time.time()
            errs = [a for a in self.agents.values() if a["status"] in ("error", "lost")]
            if self.stopped:
                self.meta["status"] = "terminated"
            elif errs and len(errs) == len(st):
                self.meta["status"] = "failed"
            elif any(a["exitCode"] in (108, 105) for a in self.agents.values()):
                self.meta["status"] = "aborted"
            else:
                self.meta["status"] = "completed"
            if errs and not self.meta.get("error"):
                self.meta["error"] = "; ".join(f"{a['name']}: {a['error'] or a['status']}" for a in errs)
            self.meta["thresholdResults"] = self.eval_thresholds()
            self.meta["agents"] = [dict(v) for v in self.agents.values()]
        self._release()
        store.write_json(os.path.join(self.dir, "report.json"), self.snapshot(full=True))
        self.save_meta()
        ACTIVE.pop(self.id, None)

    def stop(self):
        self.stopped = True
        for aid in self.agents:
            send(aid, {"cmd": "stop", "runId": self.id})

    # -------------------------------------------------------- agent reports --
    def event(self, aid, body):
        if aid not in self.agents:
            return
        t = body.get("type")
        if t == "ready":
            self._set_agent(aid, status="ready")
        elif t == "started":
            self._set_agent(aid, status="running")
        elif t == "done":
            code = body.get("exitCode")
            self._set_agent(aid, status="done", exitCode=code)
        elif t == "error":
            self._set_agent(aid, status="error", error=str(body.get("error") or "unknown error")[:2000])
        elif t == "cancelled":
            self._set_agent(aid, status="cancelled")

    def ingest_batch(self, aid, body):
        """Merge one second (or more) of pre-aggregated metrics from an agent."""
        if aid not in self.agents:
            return
        seq = body.get("seq", 0)
        d = body.get("data") or {}
        name = self.agents[aid]["name"]
        with self.lock:
            if seq <= self.batches[aid]:
                return  # duplicate (agent retried after a timeout)
            self.batches[aid] = seq
            for sec, v in (d.get("vus") or {}).items():
                self.agent_vus[aid][int(sec)] = int(v)
            for sec, v in (d.get("sys") or {}).items():
                self.agent_sys[aid][int(sec)] = v
            self.dropped += int(d.get("dropped") or 0)
            for rid, secs in (d.get("reqs") or {}).items():
                pr = self.per_req.get(rid)
                if pr is None:
                    pr = self.per_req[rid] = Agg()
                for sec, m in secs.items():
                    sec = int(sec)
                    durs = m.get("d") or []
                    self.agents[aid]["requests"] += len(durs)
                    for a in (self.overall, pr):
                        a.durs.extend(durs)
                        a.count += len(durs)
                        b = a.bucket(sec)
                        b["d"].extend(durs)
                    for status, error, n in m.get("e") or []:
                        error = self.masker.text(error)
                        for a in (self.overall, pr):
                            a.errors += n
                            a.bucket(sec)["e"] += n
                        key = (rid, status, error)
                        self.errors[key] = self.errors.get(key, 0) + n
                    for check, ok, bad in m.get("c") or []:
                        for a in (self.overall, pr):
                            a.checks += ok + bad
                            a.check_fail += bad
                            b = a.bucket(sec)
                            b["c"] += ok + bad
                            b["cf"] += bad
                        t = self.tests.setdefault((rid, check), [0, 0])
                        t[0] += ok
                        t[1] += bad
            for c in d.get("console") or []:
                if len(self.console) < 2000:
                    self.console.append({"level": c.get("level", "info"), "msg": self.masker.text(f"[{name}] {c.get('msg', '')}"), "time": c.get("time") or time.time()})
            for ph in d.get("phases") or []:
                ph = self.masker.obj(ph)
                ph["agent"] = name
                self.phases.append(ph)
        self.meta["agents"] = [dict(v) for v in self.agents.values()]

    # ---------------------------------------------------------------- report --
    def snapshot(self, full=False, since=0):
        with self.lock:
            vus, sysm = {}, {}
            for per in self.agent_vus.values():
                for sec, v in per.items():
                    vus[sec] = vus.get(sec, 0) + v
            for per in self.agent_sys.values():
                for sec, v in per.items():
                    cur = sysm.get(sec)
                    sysm[sec] = {"cpu": max(v.get("cpu", 0), cur["cpu"] if cur else 0), "mem": max(v.get("mem", 0), cur["mem"] if cur else 0)}
            self.vus, self.sys = vus, sysm
            agents_out = []
            for aid, ag in self.agents.items():
                s = self.agent_sys[aid]
                agents_out.append(dict(ag, peakCpu=max((x.get("cpu", 0) for x in s.values()), default=None),
                                       peakMem=max((x.get("mem", 0) for x in s.values()), default=None),
                                       cpu=[{"t": k, "v": v.get("cpu", 0)} for k, v in sorted(s.items())]))
        data = super().snapshot(full=full, since=since)
        data["agents"] = agents_out
        return data


def start_distributed(collection, cfg, env, agent_ids):
    if cfg.get("type") == "functional":
        raise RuntimeError("Functional runs always run on this machine; choose Performance to use load generators")
    if not agent_ids:
        raise RuntimeError("Select at least one load generator")
    online = {a["id"]: a for a in list_agents() if a["status"] == "approved" and a["online"]}
    missing = [aid for aid in agent_ids if aid not in online]
    if missing:
        raise RuntimeError("Load generator(s) offline or not approved: " + ", ".join(missing))
    busy = [online[aid]["name"] for aid in agent_ids if online[aid].get("runId") and online[aid]["runId"] in ACTIVE]
    if busy:
        raise RuntimeError("Busy with another run: " + ", ".join(busy))
    if not select_requests(collection, cfg.get("requestIds")):
        raise RuntimeError("Select at least one request")
    rows = []
    if cfg.get("datafileId"):
        rows = (store.get_item("datafiles", cfg["datafileId"]) or {}).get("rows", [])
    return DistRun(collection, cfg, env, rows, list(agent_ids)).start()
