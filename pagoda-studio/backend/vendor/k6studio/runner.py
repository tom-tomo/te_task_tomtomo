"""Run k6, stream its JSON output and aggregate Postman-style performance metrics."""
import json
import math
import os
import shutil
import subprocess
import tempfile
import threading
import time
from datetime import datetime

from . import k6proc, store
from .generator import (generate, profile_label, default_config, select_requests, METRIC_LABEL, COND_LABEL, is_rps, max_vus_of,
                        secret_env, secret_values)
from .masking import Masker, is_masked
from .version import __version__

try:
    import psutil
except ImportError:  # optional
    psutil = None

ACTIVE = {}  # run_id -> Run
_k6_info = {}


def k6_bin():
    for name in k6proc.k6_binary_names():
        local = os.path.join(store.ROOT, "bin", name)
        if os.path.exists(local):
            return local
    return shutil.which("k6")


def k6_info():
    if _k6_info:
        return _k6_info
    b = k6_bin()
    info = {"path": b, "version": None, "summaryFlag": ["--no-summary"]}
    if b:
        try:
            info["version"] = subprocess.run([b, "version"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20).stdout.strip()
            h = subprocess.run([b, "run", "--help"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20).stdout
            if "--summary-mode" in h:
                info["summaryFlag"] = ["--summary-mode", "disabled"]
        except Exception:
            pass
    _k6_info.update(info)
    return _k6_info


def k6_cmd(script, extra=()):
    info = k6_info()
    if not info["path"]:
        raise RuntimeError("k6 binary not found. Run ./setup.sh or install k6 (https://grafana.com/docs/k6/latest/set-up/install-k6/)")
    return [info["path"], "run", "--quiet", "--log-format", "json", "--no-usage-report", *info["summaryFlag"], *extra, script]


def percentile(sorted_vals, p):
    if not sorted_vals:
        return 0
    k = (len(sorted_vals) - 1) * p / 100.0
    f = math.floor(k)
    c = min(f + 1, len(sorted_vals) - 1)
    return sorted_vals[f] + (sorted_vals[c] - sorted_vals[f]) * (k - f)


def stats(durs):
    if not durs:
        return {"avg": 0, "min": 0, "max": 0, "p90": 0, "p95": 0, "p99": 0}
    s = sorted(durs)
    return {"avg": sum(s) / len(s), "min": s[0], "max": s[-1],
            "p90": percentile(s, 90), "p95": percentile(s, 95), "p99": percentile(s, 99)}


def _ts(s):
    try:
        return datetime.fromisoformat(s).timestamp()
    except ValueError:
        return time.time()


class Agg:
    """Aggregates one dimension (overall or one request)."""

    def __init__(self):
        self.durs = []
        self.count = 0
        self.errors = 0
        self.checks = 0
        self.check_fail = 0
        self.buckets = {}  # sec -> [durs], errors, checks, check_fail

    def bucket(self, sec):
        b = self.buckets.get(sec)
        if b is None:
            b = self.buckets[sec] = {"d": [], "e": 0, "c": 0, "cf": 0}
        return b


class Run:
    def __init__(self, collection, cfg, env=None, data_rows=None):
        self.id = store.new_id("run_")
        self.collection = collection
        self.cfg = cfg
        self.env = env
        self.data_rows = data_rows or []
        self.secret_env = secret_env(env)  # VAR_<name> -> value, handed to k6 as process env, never written to disk
        self.secret_keys = set(secret_values(env))
        self.masker = Masker(self.secret_env.values())
        self.dir = store.run_path(self.id)
        os.makedirs(self.dir, exist_ok=True)
        self.proc = None
        self.lock = threading.Lock()
        self.stopped = False
        self.functional = cfg.get("type") == "functional"
        pairs = select_requests(collection, cfg.get("requestIds"))
        self.req_names = [r["name"] for r, _ in pairs]
        self.req_methods = [r["method"] for r, _ in pairs]
        self.overall = Agg()
        self.per_req = {}
        self.vus = {}
        self.dropped = 0  # k6 dropped_iterations: arrival-rate iterations that could not start (no free VU)
        self.sys = {}
        self.tests = {}   # (rid, check) -> [pass, fail]
        self.errors = {}  # (rid, status, error) -> count
        self.results = []  # functional request results
        self.phases = []  # setup / teardown request results
        self.iterations = []  # functional iteration env snapshots
        self.console = []
        self.final_env = None
        self.meta = {
            "id": self.id, "number": store.next_run_number(collection["id"]), "studioVersion": __version__, "collectionId": collection["id"],
            "collectionName": collection["name"], "environmentId": (env or {}).get("id"),
            "environmentName": (env or {}).get("name", "No environment"), "type": cfg.get("type"),
            "config": cfg, "status": "queued", "startedAt": time.time(), "endedAt": None,
            "profileLabel": profile_label(cfg) if not self.functional else "Functional",
            "requests": [{"idx": i, "name": n, "method": m} for i, (n, m) in enumerate(zip(self.req_names, self.req_methods))],
            "error": None, "exitCode": None, "thresholdResults": [],
            "setup": [r["name"] for r, _ in select_requests(collection, cfg.get("setupIds"))] if cfg.get("setupIds") else [],
            "teardown": [r["name"] for r, _ in select_requests(collection, cfg.get("teardownIds"))] if cfg.get("teardownIds") else [],
        }
        if is_rps(cfg):
            self.meta["maxVus"] = max_vus_of(cfg, len(self.req_names))
        report_body = 0
        if self.functional:
            report_body = 50000 if cfg.get("persistResponses", True) else 0
        self.script = generate(collection, cfg, env, self.data_rows, report=self.functional, report_body=report_body)
        with open(os.path.join(self.dir, "script.js"), "w", encoding="utf-8") as f:
            f.write(self.script)
        self.save_meta()

    # ------------------------------------------------------------- lifecycle --
    def save_meta(self):
        store.write_json(os.path.join(self.dir, "meta.json"), self.meta)

    def start(self):
        self.port = k6proc.free_port()
        cmd = k6_cmd("script.js", ["--out", "json=metrics.json", "--address", f"127.0.0.1:{self.port}"])
        env = dict(os.environ, K6_NO_USAGE_REPORT="true", K6_NO_COLOR="true", **self.secret_env)
        self.meta["status"] = "running"
        self.meta["startedAt"] = time.time()
        self.meta["command"] = " ".join(cmd)
        self.save_meta()
        ACTIVE[self.id] = self
        self.proc = k6proc.popen(cmd, self.dir, env)
        threading.Thread(target=self._read_logs, args=(self.proc.stderr,), daemon=True).start()
        threading.Thread(target=self._read_logs, args=(self.proc.stdout,), daemon=True).start()
        threading.Thread(target=self._tail_metrics, daemon=True).start()
        if psutil:
            threading.Thread(target=self._sample_sys, daemon=True).start()
        threading.Thread(target=self._wait, daemon=True).start()
        return self

    def stop(self):
        self.stopped = True
        k6proc.stop(self.proc, getattr(self, "port", None))

    def _wait(self):
        code = self.proc.wait()
        time.sleep(1.2)  # let tail finish
        self._done = True
        time.sleep(0.3)
        with self.lock:
            self.meta["exitCode"] = code
            self.meta["endedAt"] = time.time()
            if self.stopped:
                self.meta["status"] = "terminated"
            elif code in (0, 99):
                self.meta["status"] = "completed"
            elif code == 108 or code == 105:
                self.meta["status"] = "aborted"
            else:
                self.meta["status"] = "failed"
                if not self.meta.get("error"):
                    errs = [c["msg"] for c in self.console if c["level"] in ("error", "fatal")]
                    self.meta["error"] = errs[-1] if errs else f"k6 exited with code {code}"
            self.meta["thresholdResults"] = self.eval_thresholds()
            if self.functional and self.cfg.get("keepVariables", True) and self.final_env is not None and self.env and self.env.get("id"):
                self._persist_env()
        snap = self.snapshot(full=True)
        store.write_json(os.path.join(self.dir, "report.json"), snap)
        self.save_meta()
        ACTIVE.pop(self.id, None)

    def _persist_env(self):
        env = store.get_item("environments", self.env["id"])
        if not env:
            return
        vals = {v["key"]: v for v in env.get("values", [])}
        overrides = self.env.get("_overrides") or {}
        for k, v in self.final_env.items():
            sv = v if isinstance(v, str) else json.dumps(v)
            if k in self.secret_keys and is_masked(sv):
                continue  # unchanged secret: the run only saw a masked copy, the stored value stays
            # a secret replaced by a script (e.g. a new login token) is saved; its "secret" flag is kept
            if k in overrides and sv == overrides[k]:
                continue  # temporary --env-var override, unchanged by scripts: keep the saved value
            if k in vals:
                vals[k]["value"] = sv
            else:
                env["values"].append({"key": k, "value": sv, "enabled": True})
        store.save_item("environments", env)

    # ------------------------------------------------------------ ingestion --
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
            if msg.startswith("__K6S__"):
                try:
                    data = json.loads(msg[7:])
                except json.JSONDecodeError:
                    continue
                with self.lock:
                    if data.get("t") == "phase":
                        data.pop("reqHeaders", None)
                        self.phases.append(data)
                    elif data.get("t") == "req":
                        self.results.append(data)
                    elif data.get("t") == "iter":
                        self.iterations.append({"iter": data.get("iter"), "vu": data.get("vu")})
                        self.final_env = data.get("env")
                continue
            with self.lock:
                if len(self.console) < 2000:
                    self.console.append({"level": level, "msg": msg, "time": time.time()})

    def _tail_metrics(self):
        path = os.path.join(self.dir, "metrics.json")
        while not os.path.exists(path):
            if getattr(self, "_done", False) or (self.proc and self.proc.poll() is not None and not os.path.exists(path)):
                time.sleep(0.5)
                if not os.path.exists(path):
                    return
            time.sleep(0.2)
        with open(path, "r", encoding="utf-8") as f:
            buf = ""
            while True:
                chunk = f.readline()
                if not chunk:
                    if getattr(self, "_done", False):
                        break
                    time.sleep(0.25)
                    continue
                buf += chunk
                if not buf.endswith("\n"):
                    continue
                line, buf = buf, ""
                if not line.startswith('{"metric":"'):
                    continue
                name = line[11:line.index('"', 11)]
                if name not in ("http_req_duration", "http_req_failed", "checks", "vus", "dropped_iterations"):
                    continue
                try:
                    o = json.loads(line)
                except json.JSONDecodeError:
                    continue
                self._ingest(name, o["data"])

    def _ingest(self, name, d):
        sec = int(_ts(d["time"]))
        v = d["value"]
        tags = d.get("tags") or {}
        with self.lock:
            if name == "vus":
                self.vus[sec] = max(self.vus.get(sec, 0), int(v))
                return
            if name == "dropped_iterations":
                self.dropped += int(v)
                return
            rid = tags.get("rid")
            if rid is None or rid == "sendRequest" or ":" in rid:
                return
            pr = self.per_req.get(rid)
            if pr is None:
                pr = self.per_req[rid] = Agg()
            if name == "http_req_duration":
                for a in (self.overall, pr):
                    a.durs.append(v)
                    a.count += 1
                    a.bucket(sec)["d"].append(v)
            elif name == "http_req_failed":
                if v:
                    for a in (self.overall, pr):
                        a.errors += 1
                        a.bucket(sec)["e"] += 1
                    key = (rid, tags.get("status", ""), self.masker.text(tags.get("error", "")) or f"HTTP {tags.get('status', '')}")
                    self.errors[key] = self.errors.get(key, 0) + 1
            elif name == "checks":
                for a in (self.overall, pr):
                    a.checks += 1
                    b = a.bucket(sec)
                    b["c"] += 1
                    if not v:
                        a.check_fail += 1
                        b["cf"] += 1
                t = self.tests.setdefault((rid, tags.get("check", "")), [0, 0])
                t[0 if v else 1] += 1

    def _sample_sys(self):
        psutil.cpu_percent(interval=None)
        while self.proc and self.proc.poll() is None:
            time.sleep(1)
            sec = int(time.time())
            with self.lock:
                self.sys[sec] = {"cpu": psutil.cpu_percent(interval=None), "mem": psutil.virtual_memory().percent}

    # -------------------------------------------------------------- results --
    def elapsed(self):
        end = self.meta.get("endedAt") or time.time()
        return max(0.001, end - self.meta["startedAt"])

    def _active_secs(self):
        secs = list(self.overall.buckets.keys())
        if not secs:
            return self.elapsed()
        return max(1, max(secs) - min(secs) + 1)

    def summary_of(self, a, dur):
        st = stats(a.durs)
        return {"total": a.count, "rps": a.count / dur if dur else 0, **st,
                "errorPct": (a.errors / a.count * 100) if a.count else 0,
                "failurePct": (a.check_fail / a.checks * 100) if a.checks else 0,
                "checks": a.checks, "checkFail": a.check_fail, "errors": a.errors}

    def eval_thresholds(self):
        out = []
        s = self.summary_of(self.overall, self._active_secs())
        for t in self.cfg.get("thresholds") or []:
            m, c, val = t.get("metric"), t.get("cond"), t.get("value")
            if m not in METRIC_LABEL or c not in COND_LABEL or val in (None, ""):
                continue
            actual = {"avg": s["avg"], "p90": s["p90"], "p95": s["p95"], "p99": s["p99"], "error": s["errorPct"], "rps": s["rps"]}[m]
            val = float(val)
            ok = {"lt": actual < val, "gt": actual > val, "lte": actual <= val, "gte": actual >= val}[c]
            out.append({"metric": m, "cond": c, "value": val, "actual": actual, "passed": ok,
                        "label": f"{METRIC_LABEL[m]} {COND_LABEL[c]} {val:g}{'%' if m == 'error' else (' req/s' if m == 'rps' else ' ms')}"})
        return out

    def timeline(self, a):
        out = []
        for sec in sorted(a.buckets):
            b = a.buckets[sec]
            st = stats(b["d"])
            n = len(b["d"])
            out.append({"t": sec, "rps": n, "avg": st["avg"], "min": st["min"], "max": st["max"], "p90": st["p90"],
                        "p95": st["p95"], "p99": st["p99"], "errorPct": (b["e"] / n * 100) if n else 0,
                        "failurePct": (b["cf"] / b["c"] * 100) if b["c"] else 0, "count": n, "errors": b["e"]})
        return out

    def snapshot(self, full=False, since=0):
        with self.lock:
            dur = self._active_secs()
            summary = self.summary_of(self.overall, dur)
            if self.sys:
                summary["peakCpu"] = max(x["cpu"] for x in self.sys.values())
                summary["peakMem"] = max(x["mem"] for x in self.sys.values())
            if self.dropped:
                summary["droppedIterations"] = self.dropped
            per = []
            for i, name in enumerate(self.req_names):
                a = self.per_req.get(str(i))
                if a is None:
                    a = Agg()
                row = self.summary_of(a, dur)
                row.update({"idx": i, "name": name, "method": self.req_methods[i]})
                per.append(row)
            data = {
                "meta": dict(self.meta, elapsed=self.elapsed()),
                "summary": summary,
                "requests": per,
                "timeline": self.timeline(self.overall),
                "timelineByRequest": {rid: self.timeline(a) for rid, a in self.per_req.items()},
                "vus": [{"t": k, "v": v} for k, v in sorted(self.vus.items())],
                "system": [{"t": k, **v} for k, v in sorted(self.sys.items())],
                "tests": [{"idx": int(k[0]) if str(k[0]).isdigit() else k[0], "name": k[1], "pass": v[0], "fail": v[1]}
                          for k, v in sorted(self.tests.items(), key=lambda kv: (str(kv[0][0]), kv[0][1]))],
                "errors": [{"idx": int(k[0]) if str(k[0]).isdigit() else k[0], "status": k[1], "error": k[2], "count": v}
                           for k, v in sorted(self.errors.items(), key=lambda kv: -kv[1])],
                "console": self.console[-500:],
                "phases": list(self.phases),
            }
            if self.functional:
                data["results"] = self.results[since:] if not full else self.results
                data["resultsTotal"] = len(self.results)
                data["iterations"] = len(self.iterations)
            return data


def load_report(run_id):
    if run_id in ACTIVE:
        return ACTIVE[run_id].snapshot(full=True)
    rep = store.read_json(store.run_path(run_id, "report.json"))
    if rep:
        rep["meta"] = store.read_json(store.run_path(run_id, "meta.json"), rep.get("meta"))
        rep["meta"]["elapsed"] = (rep["meta"].get("endedAt") or rep["meta"]["startedAt"]) - rep["meta"]["startedAt"]
        return rep
    meta = store.read_json(store.run_path(run_id, "meta.json"))
    if meta:
        if meta.get("status") in ("running", "queued"):
            meta["status"] = "terminated"
        return {"meta": meta, "summary": {}, "requests": [], "timeline": [], "timelineByRequest": {}, "vus": [],
                "system": [], "tests": [], "errors": [], "console": []}
    return None


def start_run(collection, cfg, env=None):
    rows = []
    if cfg.get("datafileId"):
        df = store.get_item("datafiles", cfg["datafileId"])
        rows = (df or {}).get("rows", [])
    return Run(collection, cfg, env, rows).start()


# -------------------------------------------------------------- single send --
def send_single(collection, request, parents, env=None, timeout=120):
    """Execute one request through k6 (so pre/post scripts behave exactly as in runs)."""
    cfg = default_config(type="functional", iterations=1)
    script = generate(collection, cfg, env, [], report=True, report_body=5_000_000, single=(request, parents))
    masker = Masker(secret_env(env).values())
    with tempfile.TemporaryDirectory(prefix="k6s_send_") as d:
        p = os.path.join(d, "send.js")
        with open(p, "w", encoding="utf-8") as f:
            f.write(script)
        t0 = time.time()
        try:
            proc = subprocess.run(k6_cmd(p), cwd=d, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
                                  env=dict(os.environ, K6_NO_USAGE_REPORT="true", **secret_env(env)))
        except subprocess.TimeoutExpired:
            return {"error": f"Request timed out after {timeout}s"}
        result, env_after, console = None, None, []
        for line in masker.text(proc.stderr + "\n" + proc.stdout).splitlines():
            if not line.strip():
                continue
            try:
                o = json.loads(line)
                msg, level = o.get("msg", ""), o.get("level", "info")
                if o.get("error"):  # k6 puts the cause in a separate field, e.g. "Request Failed" + error="request timeout"
                    msg = f"{msg}: {o['error']}"
            except json.JSONDecodeError:
                msg, level = line, "info"
            if msg.startswith("__K6S__"):
                data = json.loads(msg[7:])
                if data.get("t") == "req":
                    result = data
                elif data.get("t") == "iter":
                    env_after = data
                continue
            console.append({"level": level, "msg": msg})
        if not result:
            errs = [c["msg"] for c in console if c["level"] in ("error", "fatal")] or [c["msg"] for c in console]
            return {"error": "\n".join(errs[-5:]) or f"k6 exited with code {proc.returncode}", "console": console,
                    "elapsed": time.time() - t0}
        return {"result": result, "vars": env_after, "console": console, "elapsed": time.time() - t0}
