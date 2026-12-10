"""Generate k6 scripts from collections + run configuration."""
import json
import os
import re

from .store import walk_requests

RUNTIME_JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "runtime.js")
SCRIPT_ARGS = "pm, postman, CryptoJS, require, tests, responseBody, responseCode, responseTime, moment, atob, btoa, expect"

PROFILES = {"fixed": "Fixed", "ramp": "Ramp up", "spike": "Spike", "peak": "Peak"}
METRICS = {
    "avg": ("http_req_duration", "avg", 1), "p90": ("http_req_duration", "p(90)", 1),
    "p95": ("http_req_duration", "p(95)", 1), "p99": ("http_req_duration", "p(99)", 1),
    "error": ("http_req_failed", "rate", 0.01), "rps": ("http_reqs", "rate", 1),
}
CONDS = {"lt": "<", "gt": ">", "lte": "<=", "gte": ">="}
METRIC_LABEL = {"avg": "Average response time", "p90": "p90 response time", "p95": "p95 response time",
                "p99": "p99 response time", "error": "Error %", "rps": "Requests per second"}
COND_LABEL = {"lt": "is less than", "gt": "is greater than", "lte": "is less than equal to", "gte": "is greater than equal to"}


def default_config(**kw):
    cfg = {
        "type": "performance", "requestIds": None, "environmentId": None, "datafileId": None,
        "profile": "fixed", "vus": 20, "durationSec": 120, "baseVus": None, "rampUpSec": None,
        "loadModel": "vus", "rps": 50, "baseRps": None, "maxVus": None,
        "thresholds": [], "thinkTimeMs": 0,
        "iterations": 1, "delayMs": 0, "bail": False, "persistResponses": True, "keepVariables": True,
    }
    cfg.update({k: v for k, v in kw.items() if v is not None})
    return cfg


def fmt_secs(s):
    s = int(round(s))
    if s % 60 == 0 and s >= 60:
        return f"{s // 60} min" + ("s" if s // 60 > 1 else "")
    return f"{s} seconds"


def profile_label(cfg):
    p = cfg.get("profile", "fixed")
    lbl = f"Ramp up ({fmt_secs(ramp_secs(cfg))}) profile" if p == "ramp" else f"{PROFILES.get(p, 'Fixed')} profile"
    return lbl


def is_rps(cfg):
    return cfg.get("type") != "functional" and cfg.get("loadModel") == "rps"


def peak_of(cfg):
    """Peak of the load curve: virtual users, or requests/second in RPS mode."""
    if is_rps(cfg):
        return max(0.01, float(cfg.get("rps") or 1))
    return max(1, int(cfg.get("vus", 1)))


def _base_default(cfg, mx):
    f = 4 if cfg.get("profile") == "ramp" else 10
    if is_rps(cfg):
        return max(min(1.0, mx), round(mx / f, 2))
    return max(1, int(mx) // f)


def base_vus(cfg):
    """Base/initial load of the curve (VUs, or req/s in RPS mode)."""
    mx = peak_of(cfg)
    v = cfg.get("baseRps") if is_rps(cfg) else cfg.get("baseVus")
    if v is None or v == "":
        return _base_default(cfg, mx)
    return max(0, float(v)) if is_rps(cfg) else max(0, int(v))


def ramp_secs(cfg):
    r = cfg.get("rampUpSec")
    total = int(cfg.get("durationSec", 60))
    if r is None or r == "":
        return max(1, total // 4)
    return max(1, min(int(r), total))


def profile_points(cfg):
    """[(t_seconds, value)] — the VU curve (or req/s curve in RPS mode). Mirrors static/runner.js profilePoints()."""
    total = max(1, int(cfg.get("durationSec", 60)))
    mx = peak_of(cfg)
    p = cfg.get("profile", "fixed")
    b = min(base_vus(cfg), mx)
    if p == "ramp":
        r = ramp_secs(cfg)
        return [(0, b), (r, mx), (total, mx)]
    if p == "spike":
        return [(0, b), (total * 0.4, b), (total * 0.5, mx), (total * 0.6, b), (total, b)]
    if p == "peak":
        return [(0, b), (total * 0.2, mx), (total * 0.8, mx), (total, b)]
    return [(0, mx), (total, mx)]


def build_options(cfg, requests):
    opts = {"summaryTrendStats": ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
            "systemTags": ["status", "method", "name", "error", "error_code", "check", "scenario", "expected_response"]}
    if cfg.get("type") == "functional":
        opts["scenarios"] = {"functional": {"executor": "per-vu-iterations", "vus": 1,
                                            "iterations": max(1, int(cfg.get("iterations", 1))), "maxDuration": "24h"}}
    else:
        p = cfg.get("profile", "fixed")
        mx = max(1, int(cfg.get("vus", 1)))
        total = max(1, int(cfg.get("durationSec", 60)))
        if is_rps(cfg):
            opts["scenarios"] = {"load": arrival_scenario(cfg, len(requests))}
        elif p == "fixed":
            opts["scenarios"] = {"load": {"executor": "constant-vus", "vus": mx, "duration": f"{total}s", "gracefulStop": "5s"}}
        else:
            pts = profile_points(cfg)
            stages = []
            for (t0, _), (t1, v1) in zip(pts, pts[1:]):
                d = max(1, int(round(t1 - t0)))
                stages.append({"duration": f"{d}s", "target": int(v1)})
            opts["scenarios"] = {"load": {"executor": "ramping-vus", "startVUs": int(pts[0][1]), "stages": stages,
                                          "gracefulRampDown": "5s", "gracefulStop": "5s"}}
        th = {}
        for t in cfg.get("thresholds") or []:
            m = METRICS.get(t.get("metric"))
            c = CONDS.get(t.get("cond"))
            if not m or not c or t.get("value") in (None, ""):
                continue
            val = float(t["value"]) * m[2]
            th.setdefault(m[0], []).append(f"{m[1]}{c}{val:g}")
        if th:
            opts["thresholds"] = th
    if any(not r["settings"].get("sslVerify", True) for r in requests):
        opts["insecureSkipTLSVerify"] = True
    mock = cfg.get("mock") or {}
    if mock.get("enabled") and str(mock.get("url", "")).startswith("https://"):
        # every request goes to the controller's own mock, which may use a self-signed certificate
        opts["insecureSkipTLSVerify"] = True
    return opts


ASSUMED_REQ_SECS = 1.0  # response-time budget per request used to size the VU pool in RPS mode


def iter_per_min(rps, n_requests):
    """Each k6 iteration runs every selected request once, so iterations = req/s ÷ requests per iteration."""
    return max(0, int(round(float(rps) * 60 / max(1, n_requests))))


def auto_max_vus(cfg, n_requests):
    """VUs needed to sustain the peak rate (Little's law): iterations/s × seconds per iteration, ×1.5 headroom."""
    it_s = peak_of(cfg) / max(1, n_requests)
    iter_secs = max(1, n_requests) * ASSUMED_REQ_SECS + (cfg.get("thinkTimeMs") or 0) / 1000
    return max(10, int(it_s * iter_secs * 1.5 + 0.999))


def max_vus_of(cfg, n_requests):
    v = cfg.get("maxVus")
    return max(1, int(v)) if v not in (None, "") else auto_max_vus(cfg, n_requests)


def arrival_scenario(cfg, n_requests):
    """Open model: k6 starts iterations at a fixed rate regardless of how slow the API is.
    Rates are per minute so fractional req/s still map to whole iterations."""
    n = max(1, n_requests)
    total = max(1, int(cfg.get("durationSec", 60)))
    mxv = max_vus_of(cfg, n)
    pre = max(1, min(mxv, (mxv + 1) // 2))
    if cfg.get("profile", "fixed") == "fixed":
        return {"executor": "constant-arrival-rate", "rate": max(1, iter_per_min(peak_of(cfg), n)), "timeUnit": "1m",
                "duration": f"{total}s", "preAllocatedVUs": pre, "maxVUs": mxv, "gracefulStop": "30s"}
    pts = profile_points(cfg)
    stages = []
    for (t0, _), (t1, v1) in zip(pts, pts[1:]):
        stages.append({"duration": f"{max(1, int(round(t1 - t0)))}s", "target": iter_per_min(v1, n)})
    return {"executor": "ramping-arrival-rate", "startRate": iter_per_min(pts[0][1], n), "timeUnit": "1m",
            "stages": stages, "preAllocatedVUs": pre, "maxVUs": mxv, "gracefulStop": "30s"}


def _effective_auth(req, parents, collection):
    chain = [req.get("auth")] + [p.get("auth") for p in reversed(parents)] + [collection.get("auth")]
    for a in chain:
        if a and a.get("type") and a["type"] != "inherit":
            return a
    return {"type": "none"}


def _fn(code):
    code = (code or "").strip()
    if not code:
        return None
    return f"function ({SCRIPT_ARGS}) {{\n{code}\n}}"


def select_requests(collection, request_ids=None):
    flat = list(walk_requests(collection.get("items", [])))
    by_id = {r["id"]: (r, p) for r, p in flat}
    if request_ids:
        return [by_id[i] for i in request_ids if i in by_id]
    return flat


def _vals(lst):
    """Variables embedded in the script. Secret values are left out (see secret_values)."""
    return {v["key"]: ("" if v.get("secret") else v.get("value", "")) for v in (lst or []) if v.get("enabled", True) and v.get("key")}


def secret_values(env=None):
    """{name: value} of the environment's enabled secret variables. They are never written into a script:
    KLA6 passes them to k6 as process environment variables VAR_<name>, which the VAR_ override in
    every generated script copies into pm.environment."""
    return {v["key"]: v.get("value", "") for v in ((env or {}).get("values") or [])
            if v.get("secret") and v.get("enabled", True) and v.get("key")}


def secret_env(env=None):
    """Process environment for k6 carrying the secret values."""
    return {"VAR_" + k: v for k, v in secret_values(env).items()}


def generate(collection, cfg, env=None, data_rows=None, report=False, report_body=0, single=None):
    """Return k6 script source.

    single: optional (request, parents) to generate a one-request script (used by Send).
    """
    pairs = [single] if single else select_requests(collection, cfg.get("requestIds"))
    reqs = _build_reqs(collection, pairs)
    setup_reqs = [] if single else _build_reqs(collection, select_requests(collection, cfg.get("setupIds") or []) if cfg.get("setupIds") else [], "setup")
    teardown_reqs = [] if single else _build_reqs(collection, select_requests(collection, cfg.get("teardownIds") or []) if cfg.get("teardownIds") else [], "teardown")
    return _assemble(collection, cfg, env, data_rows, report, report_body, reqs, setup_reqs, teardown_reqs)


def _build_reqs(collection, pairs, phase=None):
    reqs = []
    for idx, (r, parents) in enumerate(pairs):
        pre = [collection.get("scripts", {}).get("pre")] + [p.get("scripts", {}).get("pre") for p in parents] + [r["scripts"].get("pre")]
        post = [collection.get("scripts", {}).get("post")] + [p.get("scripts", {}).get("post") for p in parents] + [r["scripts"].get("post")]
        url = r["url"]
        reqs.append({
            "obj": {
                "id": r["id"], "idx": idx, "name": r["name"], "method": r["method"].upper(), "url": url,
                "pathVariables": [{"key": p["key"], "value": p.get("value", "")} for p in r.get("pathVariables", []) if p.get("key") and (":" + p["key"]) in url],
                "headers": [{"key": h["key"], "value": h.get("value", "")} for h in r.get("headers", []) if h.get("enabled", True) and h.get("key")],
                "body": r.get("body") or {"mode": "none"},
                "auth": _effective_auth(r, parents, collection),
                "settings": r.get("settings", {}),
            },
            "pre": [f for f in (_fn(c) for c in pre) if f],
            "post": [f for f in (_fn(c) for c in post) if f],
            "settings": r.get("settings", {}),
        })
        if phase:
            reqs[-1]["obj"]["rid"] = f"{phase}:{idx}"
    return reqs


def _req_array(name, reqs):
    out = [f"const {name} = ["]
    for rq in reqs:
        o = json.dumps(rq["obj"], ensure_ascii=False, indent=2)
        o = o[:-2] + ",\n  \"pre\": [" + ",\n".join(rq["pre"]) + "],\n  \"post\": [" + ",\n".join(rq["post"]) + "]\n}"
        out.append(o + ",")
    out.append("];\n")
    return out


def _assemble(collection, cfg, env, data_rows, report, report_body, reqs, setup_reqs, teardown_reqs):
    options = build_options(cfg, reqs)
    env_vals = _vals((env or {}).get("values"))
    coll_vals = {v["key"]: v.get("value", "") for v in (collection.get("variables") or []) if v.get("enabled", True) and v.get("key")}
    data_rows = data_rows or []

    out = []
    out.append(f"// Generated by KLA6 — collection: {collection.get('name', '')}")
    if not report:
        out.append(f"// Run with:  k6 run {re.sub(r'[^A-Za-z0-9_.-]+', '_', collection.get('name', 'script'))}.js")
    out.append("import http from 'k6/http';")
    out.append("import { check, sleep } from 'k6';")
    out.append("import crypto from 'k6/crypto';")
    out.append("import encoding from 'k6/encoding';")
    out.append("import exec from 'k6/execution';")
    out.append("import { SharedArray } from 'k6/data';\n")
    out.append("export const options = " + json.dumps(options, indent=2) + ";\n")
    out.append("const __VARS = {")
    out.append("  env: " + json.dumps(env_vals, ensure_ascii=False) + ",")
    out.append("  coll: " + json.dumps(coll_vals, ensure_ascii=False) + ",")
    out.append("  globals: {},")
    out.append("  envName: " + json.dumps((env or {}).get("name") or None, ensure_ascii=False) + ",")
    out.append("};")
    secrets = sorted(secret_values(env))
    if secrets:
        out.append("// Secret variables are NOT included in this file: " + ", ".join(secrets))
        out.append("// Pass them at run time, e.g.  k6 run " + " ".join(f"-e VAR_{k}=..." for k in secrets[:3]) + " script.js")
        out.append("// (or as environment variables VAR_<name>, which keeps them out of the process list).")
    out.append("// Override any variable from the command line: k6 run -e VAR_baseUrl=https://... script.js")
    out.append("Object.keys(__ENV).forEach((k) => { if (k.indexOf('VAR_') === 0) __VARS.env[k.slice(4)] = __ENV[k]; });")
    out.append("const __DATA = new SharedArray('iteration-data', () => " + json.dumps(data_rows, ensure_ascii=False) + ");")
    out.append(f"const __REPORT = {'true' if report else 'false'};")
    out.append(f"const __REPORT_BODY = {int(report_body)};")
    out.append(f"const __DELAY = {int(cfg.get('delayMs') or 0) if cfg.get('type') == 'functional' else 0};")
    out.append(f"const __THINK = {int(cfg.get('thinkTimeMs') or 0) if cfg.get('type') != 'functional' else 0};")
    mock = cfg.get("mock") or {}
    out.append("const __MOCK = " + (json.dumps(mock.get("url")) if mock.get("enabled") and mock.get("url") else "null") + ";")
    out.append(f"const __BAIL = {'true' if cfg.get('bail') and cfg.get('type') == 'functional' else 'false'};\n")
    with open(RUNTIME_JS, "r", encoding="utf-8") as f:
        out.append(f.read())
    out.append("\n// ------------------------------------------------------------- requests --")
    out += _req_array("__REQUESTS", reqs)
    if setup_reqs:
        out.append("// Setup: runs once before the load starts; variables it sets are shared with every virtual user.")
        out += _req_array("__SETUP", setup_reqs)
        out.append("export function setup() {\n  return __phase(__SETUP, 'setup');\n}\n")
    if teardown_reqs:
        out.append("// Teardown: runs once after the load finishes.")
        out += _req_array("__TEARDOWN", teardown_reqs)
        out.append("export function teardown(data) {\n  __adopt(data);\n  __phase(__TEARDOWN, 'teardown');\n}\n")
    out.append("export default function (data) {\n  __adopt(data);\n  __iteration();\n}")
    return "\n".join(out) + "\n"
