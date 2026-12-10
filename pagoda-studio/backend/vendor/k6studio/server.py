"""Flask web server + REST API for KLA6."""
import csv
import io
import json
import os
import random
import re
import socket
import sys
import time

from flask import Flask, Response, jsonify, redirect, request, send_from_directory, session

from . import agents, auth, importers, runner, store
from .generator import default_config, generate
from .report import render_html
from .masking import is_masked
from .version import RELEASE_DATE, __version__

STATIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
app = Flask(__name__, static_folder=STATIC, static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 100 * 1024 * 1024
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax", PERMANENT_SESSION_LIFETIME=12 * 3600)
app.secret_key = auth.secret_key()

# Paths reachable without a UI login: the login page and static assets (no data in them), the agent
# protocol (own token auth) and the mock server (load generators call it during mock runs).
PUBLIC_PREFIXES = ("/login", "/api/login", "/api/auth", "/agent/api/", "/mock/", "/static/")


@app.before_request
def require_login():
    if not auth.enabled() or request.path.startswith(PUBLIC_PREFIXES):
        return None
    user = session.get("user")
    if user and any(u["username"] == user for u in auth.list_users()):
        return None
    if request.path.startswith("/api/"):
        return jsonify({"error": "Login required", "login": True}), 401
    return redirect("/login")


@app.get("/login")
def login_page():
    return send_from_directory(STATIC, "login.html")


@app.post("/api/login")
def login():
    body = request.get_json(silent=True) or {}
    if not auth.verify(body.get("username", ""), body.get("password", ""), request.remote_addr or "?"):
        time.sleep(0.5)
        return err("Invalid username or password", 401)
    session.clear()
    session.permanent = True
    session["user"] = body["username"]
    return jsonify({"ok": True})


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/auth")
def auth_status():
    return jsonify({"enabled": auth.enabled(), "user": session.get("user")})


def err(msg, code=400):
    return jsonify({"error": msg}), code


@app.errorhandler(Exception)
def unexpected_error(e):
    """Unexpected server errors: full traceback in the console, the actual reason in the UI (not just 'HTTP 500')."""
    from werkzeug.exceptions import HTTPException
    if isinstance(e, HTTPException):
        return e
    import traceback
    print(f"\n!! error in {request.method} {request.path}:", file=sys.stderr)
    traceback.print_exception(type(e), e, e.__traceback__, file=sys.stderr)
    sys.stderr.flush()
    msg = f"{type(e).__name__}: {e}"
    if request.path.startswith("/api/") or request.path.startswith("/agent/api/"):
        return jsonify({"error": msg}), 500
    return Response("KLA6 error: " + msg, status=500, mimetype="text/plain")


def _safe_name(s):
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", s or "script").strip("_") or "script"


@app.after_request
def no_cache(resp):
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.get("/")
def index():
    return send_from_directory(STATIC, "index.html")


@app.get("/api/system")
def system():
    info = runner.k6_info()
    return jsonify({"version": __version__, "releaseDate": RELEASE_DATE, "k6": info.get("version"), "k6Path": info.get("path"), "dataDir": store.DATA_DIR, "root": store.ROOT,
                    "authEnabled": auth.enabled(), "user": session.get("user"),
                    "tls": bool(app.config.get("K6S_TLS")), "fingerprint": (app.config.get("K6S_TLS") or {}).get("fingerprint")})


# ------------------------------------------------------------- collections --
@app.get("/api/collections")
def list_collections():
    return jsonify(store.list_items("collections"))


@app.post("/api/collections")
def create_collection():
    body = request.get_json(silent=True) or {}
    c = store.empty_collection(body.get("name") or "New Collection")
    if body.get("baseUrl"):
        c["variables"].append({"key": "baseUrl", "value": body["baseUrl"], "enabled": True, "description": "Base URL"})
    return jsonify(store.save_item("collections", c))


@app.get("/api/collections/<cid>")
def get_collection(cid):
    c = store.get_item("collections", cid)
    return jsonify(c) if c else err("Collection not found", 404)


@app.put("/api/collections/<cid>")
def put_collection(cid):
    body = request.get_json(silent=True)
    if not body:
        return err("Invalid body")
    body["id"] = cid
    return jsonify(store.save_item("collections", store.normalize_collection(body)))


@app.delete("/api/collections/<cid>")
def delete_collection(cid):
    return jsonify({"ok": store.delete_item("collections", cid)})


@app.post("/api/collections/<cid>/duplicate")
def duplicate_collection(cid):
    c = store.get_item("collections", cid)
    if not c:
        return err("Collection not found", 404)
    c["id"] = store.new_id("c_")
    c["name"] += " Copy"
    store.reassign_ids(c["items"])
    return jsonify(store.save_item("collections", c))


@app.get("/api/collections/<cid>/export")
def export_collection(cid):
    c = store.get_item("collections", cid)
    if not c:
        return err("Collection not found", 404)
    fmt = request.args.get("format", "postman")
    if fmt == "k6":
        env = store.get_item("environments", request.args.get("environmentId") or "")
        src = generate(c, default_config(), env)
        return Response(src, mimetype="application/javascript",
                        headers={"Content-Disposition": f'attachment; filename="{_safe_name(c["name"])}.js"'})
    data = importers.to_postman(c)
    return Response(json.dumps(data, indent=2, ensure_ascii=False), mimetype="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{_safe_name(c["name"])}.postman_collection.json"'})


# ------------------------------------------------------------------ import --
@app.post("/api/import")
def do_import():
    texts = []
    for f in request.files.getlist("files"):
        texts.append((f.read().decode("utf-8", "replace"), f.filename or ""))
    if request.form.get("text"):
        texts.append((request.form["text"], "pasted"))
    js = request.get_json(silent=True) if request.is_json else None
    if js and js.get("text"):
        texts.append((js["text"], js.get("filename", "pasted")))
    if not texts:
        return err("No file or text provided")
    created = {"collections": [], "environments": [], "formats": [], "errors": []}
    for text, name in texts:
        try:
            res = importers.import_text(text, name)
        except importers.ImportErrorK6 as e:
            created["errors"].append(f"{name}: {e}")
            continue
        except Exception as e:  # noqa
            created["errors"].append(f"{name}: failed to import ({e})")
            continue
        created["formats"].append(res.get("format"))
        for c in res["collections"]:
            created["collections"].append(store.save_item("collections", c))
        for e in res["environments"]:
            created["environments"].append(store.save_item("environments", e))
    if not created["collections"] and not created["environments"]:
        return err("; ".join(created["errors"]) or "Nothing imported")
    return jsonify(created)


# ------------------------------------------------------------ environments --
@app.get("/api/environments")
def list_envs():
    return jsonify(sorted(store.list_items("environments"), key=lambda e: e.get("name", "").lower()))


@app.post("/api/environments")
def create_env():
    body = request.get_json(silent=True) or {}
    e = {"id": store.new_id("e_"), "name": body.get("name") or "New Environment", "values": body.get("values") or []}
    return jsonify(store.save_item("environments", e))


@app.put("/api/environments/<eid>")
def put_env(eid):
    body = request.get_json(silent=True) or {}
    body["id"] = eid
    return jsonify(store.save_item("environments", body))


@app.delete("/api/environments/<eid>")
def delete_env(eid):
    return jsonify({"ok": store.delete_item("environments", eid)})


@app.get("/api/environments/<eid>/export")
def export_env(eid):
    e = store.get_item("environments", eid)
    if not e:
        return err("Not found", 404)
    # secret values are not exported (Postman marks them "secret"; fill them in after importing)
    out = {"name": e["name"], "values": [{"key": v["key"], "value": "" if v.get("secret") else v.get("value", ""), "enabled": v.get("enabled", True),
                                          "type": "secret" if v.get("secret") else "default"} for v in e.get("values", [])],
           "_postman_variable_scope": "environment"}
    return Response(json.dumps(out, indent=2), mimetype="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{_safe_name(e["name"])}.postman_environment.json"'})


# --------------------------------------------------------------- datafiles --
def parse_datafile(name, raw):
    text = raw.decode("utf-8-sig", "replace")
    if name.lower().endswith(".json") or text.lstrip().startswith("["):
        rows = json.loads(text)
        if not isinstance(rows, list):
            raise ValueError("JSON data file must be an array of objects")
        return [r if isinstance(r, dict) else {"value": r} for r in rows]
    # Excel in many locales (e.g. Indonesian) saves CSV with ';' — detect the delimiter from the header line
    head = text.split("\n", 1)[0]
    delim = max([",", ";", "\t", "|"], key=lambda d: head.count(d))
    if head.count(delim) == 0:
        delim = ","
    rows = []
    for r in csv.DictReader(io.StringIO(text), delimiter=delim):
        rows.append({(k or "").strip(): (v if v is not None else "") for k, v in r.items() if k is not None})
    return rows


@app.get("/api/datafiles")
def list_datafiles():
    return jsonify([{k: v for k, v in d.items() if k != "rows"} | {"preview": d.get("rows", [])[:5]} for d in store.list_items("datafiles")])


@app.post("/api/datafiles")
def upload_datafile():
    f = request.files.get("file")
    if not f:
        return err("No file")
    try:
        rows = parse_datafile(f.filename or "data.csv", f.read())
    except Exception as e:  # noqa
        return err(f"Could not parse data file: {e}")
    d = {"id": store.new_id("d_"), "name": f.filename, "rows": rows, "count": len(rows),
         "columns": list(rows[0].keys()) if rows else []}
    store.save_item("datafiles", d)
    return jsonify({k: v for k, v in d.items() if k != "rows"})


@app.delete("/api/datafiles/<did>")
def delete_datafile(did):
    return jsonify({"ok": store.delete_item("datafiles", did)})


# -------------------------------------------------------------------- send --
def _find(items, rid, parents=()):
    for it in items:
        if it.get("id") == rid:
            return it, list(parents)
        if it.get("type") == "folder":
            r = _find(it.get("items", []), rid, parents + (it,))
            if r:
                return r
    return None


@app.post("/api/send")
def send():
    body = request.get_json(silent=True) or {}
    req = body.get("request")
    if not req:
        return err("Missing request")
    store.normalize_request(req)
    coll = store.get_item("collections", body.get("collectionId") or "") or store.empty_collection("Scratch")
    if body.get("collection"):  # unsaved collection-level changes
        coll = store.normalize_collection(body["collection"])
    found = _find(coll.get("items", []), req.get("id"))
    parents = found[1] if found else []
    env = store.get_item("environments", body.get("environmentId") or "")
    res = runner.send_single(coll, req, parents, env)
    # persist variable changes made by scripts (like Postman)
    v = res.get("vars")
    if v:
        if env:
            before = {x["key"]: x for x in env.get("values", [])}
            changed = False
            for k, val in (v.get("env") or {}).items():
                sval = val if isinstance(val, str) else json.dumps(val)
                if before.get(k, {}).get("secret") and is_masked(sval):
                    continue  # unchanged secret: the result only has the masked copy, keep the stored value
                # a secret that a script replaced (e.g. a new login token) is saved and stays secret
                if k in before:
                    if before[k].get("value") != sval:
                        before[k]["value"] = sval
                        changed = True
                else:
                    env["values"].append({"key": k, "value": sval, "enabled": True})
                    changed = True
            if changed:
                store.save_item("environments", env)
                res["envUpdated"] = True
        if found and body.get("collectionId"):
            stored = store.get_item("collections", body["collectionId"])
            if stored:
                cv = {x["key"]: x for x in stored.get("variables", [])}
                changed = False
                for k, val in (v.get("coll") or {}).items():
                    sval = val if isinstance(val, str) else json.dumps(val)
                    if k in cv and cv[k].get("value") != sval:
                        cv[k]["value"] = sval
                        changed = True
                    elif k not in cv:
                        stored["variables"].append({"key": k, "value": sval, "enabled": True, "description": ""})
                        changed = True
                if changed:
                    store.save_item("collections", stored)
                    res["collectionUpdated"] = True
    return jsonify(res)


# --------------------------------------------------------------- generate --
def _cfg_from(body):
    cfg = default_config(**(body.get("config") or {}))
    mock = cfg.get("mock") or {}
    if mock.get("enabled") and body.get("collectionId"):
        mock["url"] = request.host_url.rstrip("/") + "/mock/" + body["collectionId"]
        cfg["mock"] = mock
    return cfg


# ------------------------------------------------------------------ mock --
_MOCK_CACHE = {}


def _mock_cfg(coll_id):
    hit = _MOCK_CACHE.get(coll_id)
    now = time.time()
    if hit and now - hit[0] < 2:
        return hit[1]
    c = store.get_item("collections", coll_id) or {}
    names = {r["id"]: r for r, _ in store.walk_requests(c.get("items", []))}
    val = ((c.get("mock") or {}), names)
    _MOCK_CACHE[coll_id] = (now, val)
    return val


@app.route("/mock/<coll_id>/<req_id>/", defaults={"rest": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
@app.route("/mock/<coll_id>/<req_id>/<path:rest>", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
def mock_endpoint(coll_id, req_id, rest):
    mock, reqs = _mock_cfg(coll_id)
    r = reqs.get(req_id) or {}
    resp = (mock.get("responses") or {}).get(req_id) or {}
    lat = float(mock.get("latencyMs") or 0)
    jit = float(mock.get("jitterMs") or 0)
    delay = max(0.0, lat + (random.uniform(-jit, jit) if jit else 0))
    if delay:
        time.sleep(delay / 1000)
    if random.random() * 100 < float(mock.get("errorRate") or 0):
        return jsonify({"error": "Simulated error from KLA6 mock server"}), int(mock.get("errorStatus") or 500)
    status = int(resp.get("status") or 200)
    body = resp.get("body")
    if body in (None, ""):
        body = json.dumps({"mock": True, "request": r.get("name", req_id), "method": request.method,
                           "path": "/" + rest, "query": request.args.to_dict()})
    ctype = resp.get("contentType") or ("application/json" if body.lstrip()[:1] in "{[" else "text/plain")
    return Response(body, status=status, content_type=ctype, headers={"X-K6Studio-Mock": "1"})


@app.post("/api/generate")
def gen():
    body = request.get_json(silent=True) or {}
    c = store.get_item("collections", body.get("collectionId") or "")
    if not c:
        return err("Collection not found", 404)
    cfg = _cfg_from(body)
    env = store.get_item("environments", cfg.get("environmentId") or "")
    rows = (store.get_item("datafiles", cfg.get("datafileId") or "") or {}).get("rows", [])
    return jsonify({"script": generate(c, cfg, env, rows), "filename": _safe_name(c["name"]) + ".js"})


# ------------------------------------------------------- load generators --
@app.get("/api/agents")
def api_agents():
    return jsonify(agents.list_agents())


@app.post("/api/agents/<aid>/approve")
def api_agent_approve(aid):
    return jsonify({"ok": agents.approve(aid, session.get("user"))})


@app.put("/api/agents/<aid>")
def api_agent_rename(aid):
    body = request.get_json(silent=True) or {}
    return jsonify({"ok": agents.rename(aid, body.get("name"))})


@app.delete("/api/agents/<aid>")
def api_agent_remove(aid):
    return jsonify({"ok": agents.remove(aid)})


# Agent protocol — authenticated with the agent's own id + secret, not with a UI login.
@app.post("/agent/api/hello")
def agent_hello():
    code, payload = agents.hello(request.get_json(silent=True) or {}, request.remote_addr)
    return jsonify(payload), code


def _agent_or_401():
    a = agents.authenticate(request.headers)
    if not a:
        return None, (jsonify({"error": "unknown agent"}), 401)
    return a, None


@app.post("/agent/api/poll")
def agent_poll():
    a, bad = _agent_or_401()
    if bad:
        return bad
    return jsonify(agents.poll(a, request.get_json(silent=True) or {}))


def _agent_run(rid):
    a, bad = _agent_or_401()
    if bad:
        return None, None, bad
    if a["status"] != "approved":
        return None, None, (jsonify({"error": "agent not approved"}), 403)
    r = runner.ACTIVE.get(rid)
    if not isinstance(r, agents.DistRun) or a["id"] not in r.agents:
        return None, None, (jsonify({"error": "run not active for this agent"}), 410)
    return a, r, None


@app.post("/agent/api/runs/<rid>/batch")
def agent_batch(rid):
    a, r, bad = _agent_run(rid)
    if bad:
        return bad
    r.ingest_batch(a["id"], request.get_json(silent=True) or {})
    return jsonify({"ok": True})


@app.post("/agent/api/runs/<rid>/event")
def agent_event(rid):
    a, r, bad = _agent_run(rid)
    if bad:
        return bad
    r.event(a["id"], request.get_json(silent=True) or {})
    return jsonify({"ok": True})


# -------------------------------------------------------------------- runs --
@app.get("/api/runs")
def list_runs():
    return jsonify(store.list_runs(request.args.get("collectionId")))


@app.post("/api/runs")
def create_run():
    body = request.get_json(silent=True) or {}
    c = store.get_item("collections", body.get("collectionId") or "")
    if not c:
        return err("Collection not found", 404)
    cfg = _cfg_from(body)
    if not runner.select_requests(c, cfg.get("requestIds")):
        return err("Select at least one request")
    env = store.get_item("environments", cfg.get("environmentId") or "")
    agent_ids = (body.get("config") or {}).get("agentIds") or []
    try:
        if agent_ids:
            r = agents.start_distributed(c, cfg, env, agent_ids)
        else:
            r = runner.start_run(c, cfg, env)
    except RuntimeError as e:
        return err(str(e), 400 if agent_ids else 500)
    return jsonify(r.meta)


@app.get("/api/runs/<rid>")
def get_run(rid):
    if rid in runner.ACTIVE:
        return jsonify(runner.ACTIVE[rid].snapshot(since=int(request.args.get("since", 0))))
    rep = runner.load_report(rid)
    return jsonify(rep) if rep else err("Run not found", 404)


@app.post("/api/runs/<rid>/stop")
def stop_run(rid):
    r = runner.ACTIVE.get(rid)
    if not r:
        return err("Run is not active", 404)
    r.stop()
    return jsonify({"ok": True})


@app.delete("/api/runs/<rid>")
def delete_run(rid):
    if rid in runner.ACTIVE:
        return err("Stop the run first")
    return jsonify({"ok": store.delete_run(rid)})


@app.get("/api/runs/<rid>/script.js")
def run_script(rid):
    p = store.run_path(rid, "script.js")
    if not os.path.exists(p):
        return err("Not found", 404)
    with open(p, encoding="utf-8") as f:
        return Response(f.read(), mimetype="application/javascript",
                        headers={"Content-Disposition": f'attachment; filename="run-{rid}.js"'})


@app.get("/api/runs/<rid>/report.html")
def run_report(rid):
    rep = runner.load_report(rid)
    if not rep:
        return err("Run not found", 404)
    html = render_html(rep)
    dl = request.args.get("download")
    headers = {"Content-Disposition": f'attachment; filename="k6studio-report-{rid}.html"'} if dl else {}
    return Response(html, mimetype="text/html", headers=headers)


@app.get("/api/runs/<rid>/report.json")
def run_report_json(rid):
    rep = runner.load_report(rid)
    if not rep:
        return err("Run not found", 404)
    return Response(json.dumps(rep, indent=1), mimetype="application/json",
                    headers={"Content-Disposition": f'attachment; filename="k6studio-report-{rid}.json"'})


# ------------------------------------------------------------------ cheroot (HTTPS) helpers --
# Connection noise cheroot prints at info level: browsers that refuse the self-signed certificate,
# clients that drop mid-handshake, plain-HTTP requests (now redirected). Real errors still print.
_NOISE = ("peer dropped the TLS connection", "attempted to speak plain HTTP", "SSL handshake",
          "plain HTTP request was redirected")

try:
    from cheroot import wsgi as _wsgi
    from cheroot import errors as _cheroot_errors
    from cheroot.ssl.builtin import BuiltinSSLAdapter as _BuiltinSSLAdapter
except ImportError:  # plain Flask dev server fallback (no HTTPS)
    _wsgi = None

if _wsgi:
    class _QuietServer(_wsgi.Server):
        def error_log(self, msg="", level=20, traceback=False):
            if not traceback and level < 40 and any(n in str(msg) for n in _NOISE):
                return
            super().error_log(msg, level, traceback)

    class _RedirectingSSLAdapter(_BuiltinSSLAdapter):
        """HTTPS adapter that answers a plain-HTTP request with a redirect to https:// instead of an error."""
        _told = False

        def wrap(self, sock):
            try:
                first = sock.recv(1, socket.MSG_PEEK)
            except OSError as e:
                raise _cheroot_errors.FatalSSLAlert(str(e)) from e
            if first and first != b"\x16" and first.isalpha():  # TLS starts with 0x16; HTTP with a method
                self._redirect(sock)
                raise _cheroot_errors.FatalSSLAlert("plain HTTP request was redirected to https")
            return super().wrap(sock)

        def _redirect(self, sock):
            data = b""
            try:
                while b"\r\n\r\n" not in data and len(data) < 16384:
                    chunk = sock.recv(4096)
                    if not chunk:
                        break
                    data += chunk
                head = data.split(b"\r\n\r\n")[0].decode("latin-1").split("\r\n")
                parts = head[0].split(" ")
                path = parts[1] if len(parts) > 1 and parts[1].startswith("/") else "/"
                host = next((h.split(":", 1)[1].strip() for h in head[1:] if h.lower().startswith("host:")), "")
                if not host:
                    a = sock.getsockname()
                    host = f"{a[0]}:{a[1]}"
                loc = f"https://{host}{path}"
                body = f"This server only speaks HTTPS: {loc}\n".encode()
                sock.sendall((f"HTTP/1.1 301 Moved Permanently\r\nLocation: {loc}\r\nContent-Type: text/plain\r\n"
                              f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n").encode("latin-1") + body)
                if not _RedirectingSSLAdapter._told:
                    _RedirectingSSLAdapter._told = True
                    print(f"note: a browser opened http:// — redirected to {loc} (this controller only speaks HTTPS)", flush=True)
            except OSError:
                pass
            finally:
                try:
                    sock.close()
                except OSError:
                    pass

    def _https_adapter(cert, key):
        return _RedirectingSSLAdapter(cert, key)


def _ignore_closed_socket_noise():
    """Windows: cheroot can flush a buffered writer after the socket is already closed, which Python reports as
    'Exception ignored ... IOBase.__del__ ... WinError 10038'. Harmless; hide only that case."""
    prev = sys.unraisablehook

    def hook(u):
        e = u.exc_value
        if isinstance(e, OSError) and (getattr(e, "winerror", None) in (10038, 10053, 10054) or e.errno == 9):
            return
        prev(u)
    sys.unraisablehook = hook


def serve(host="127.0.0.1", port=5600, debug=False, threads=32, tls=None):
    """tls: None for plain HTTP, or {"cert": path, "key": path, "fingerprint": "SHA256:..."}."""
    app.config["K6S_TLS"] = tls
    if tls:
        app.config["SESSION_COOKIE_SECURE"] = True
    try:
        from cheroot import wsgi  # production WSGI server with TLS, works on Windows
    except ImportError:
        if tls:
            raise SystemExit("HTTPS needs the 'cheroot' package: pip install -r requirements.txt")
        app.run(host=host, port=port, debug=debug, threaded=True, use_reloader=False)
        return
    srv = _QuietServer((host, port), app, numthreads=threads, server_name="KLA6", timeout=120)
    if tls:
        srv.ssl_adapter = _https_adapter(tls["cert"], tls["key"])
        _ignore_closed_socket_noise()
    try:
        srv.start()
    except KeyboardInterrupt:
        srv.stop()
