"""Importers: Postman (v2.0/v2.1 + environments), OpenAPI 3.x / Swagger 2.0 (JSON/YAML),
Apidog (native export + its Postman/OpenAPI exports), Insomnia v4, HAR, and cURL commands."""
import json
import re
import shlex
from urllib.parse import urlsplit, parse_qsl

import yaml

from .store import (empty_collection, empty_folder, empty_request, new_id, normalize_collection)


class ImportErrorK6(Exception):
    pass


def parse_text(text):
    text = text.strip().lstrip("﻿")
    if not text:
        raise ImportErrorK6("File is empty")
    if text.startswith("curl ") or text.startswith("curl\t") or "\ncurl " in text:
        return "curl", text
    try:
        return "obj", json.loads(text)
    except json.JSONDecodeError:
        pass
    try:
        obj = yaml.safe_load(text)
        if isinstance(obj, (dict, list)):
            return "obj", obj
    except yaml.YAMLError:
        pass
    raise ImportErrorK6("Unrecognized format: expected JSON, YAML or cURL")


def import_text(text, filename=""):
    kind, obj = parse_text(text)
    if kind == "curl":
        return {"collections": [from_curl(obj, filename)], "environments": [], "format": "cURL"}
    return import_obj(obj, filename)


def import_obj(obj, filename=""):
    if isinstance(obj, dict):
        info = obj.get("info") or {}
        schema = str(info.get("schema", "")) if isinstance(info, dict) else ""
        if "postman" in schema or ("item" in obj and isinstance(info, dict) and "name" in info):
            return {"collections": [from_postman(obj)], "environments": [], "format": "Postman Collection"}
        if "values" in obj and ("_postman_variable_scope" in obj or "name" in obj) and isinstance(obj["values"], list):
            return {"collections": [], "environments": [from_postman_env(obj)], "format": "Postman Environment"}
        if "openapi" in obj or "swagger" in obj:
            return {"collections": [from_openapi(obj)], "environments": [], "format": "OpenAPI " + str(obj.get("openapi") or obj.get("swagger"))}
        if "apidogProject" in obj or "apiCollection" in obj:
            return from_apidog(obj)
        if obj.get("_type") == "export" and "resources" in obj:
            return from_insomnia(obj)
        if "log" in obj and isinstance(obj["log"], dict) and "entries" in obj["log"]:
            return {"collections": [from_har(obj, filename)], "environments": [], "format": "HAR"}
        if "collection" in obj and isinstance(obj["collection"], dict):  # Postman API wrapper
            return import_obj(obj["collection"], filename)
        if "environment" in obj and isinstance(obj["environment"], dict):
            return import_obj(obj["environment"], filename)
        if obj.get("k6studio") == "collection" and "collection" in obj:
            return {"collections": [normalize_collection(obj["collection"])], "environments": [], "format": "KLA6"}
    raise ImportErrorK6("Unsupported file. Supported: Postman, OpenAPI/Swagger, Apidog, Insomnia, HAR, cURL")


# ------------------------------------------------------------------ helpers --
def kv(items, key="key", value="value"):
    out = []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        k = it.get(key) if it.get(key) is not None else it.get("name")
        if k is None:
            continue
        out.append({"key": str(k), "value": "" if it.get(value) is None else str(it.get(value)),
                    "enabled": not it.get("disabled", False), "description": _desc(it.get("description"))})
    return out


def _desc(d):
    if isinstance(d, dict):
        return d.get("content", "") or ""
    return d or ""


def _script(events, listen):
    for ev in events or []:
        if ev.get("listen") == listen:
            ex = (ev.get("script") or {}).get("exec", "")
            return "\n".join(ex) if isinstance(ex, list) else str(ex or "")
    return ""


def _pm_auth(a):
    if not a:
        return None
    t = a.get("type", "noauth")

    def val(key):
        v = a.get(t)
        if isinstance(v, list):
            for x in v:
                if x.get("key") == key:
                    return str(x.get("value", ""))
        elif isinstance(v, dict):
            return str(v.get(key, ""))
        return ""

    if t == "noauth":
        return {"type": "none"}
    if t == "bearer":
        return {"type": "bearer", "token": val("token")}
    if t == "basic":
        return {"type": "basic", "username": val("username"), "password": val("password")}
    if t == "apikey":
        return {"type": "apikey", "key": val("key"), "value": val("value"), "in": val("in") or "header"}
    if t == "oauth2":
        return {"type": "bearer", "token": val("accessToken")}
    return {"type": "none"}


# ------------------------------------------------------------------ Postman --
def _pm_url(u):
    if isinstance(u, str):
        raw = u
        return raw, [], []
    u = u or {}
    raw = u.get("raw")
    if not raw:
        host = u.get("host", "")
        host = ".".join(host) if isinstance(host, list) else host
        path = u.get("path", "")
        path = "/".join(path) if isinstance(path, list) else path
        raw = ((u.get("protocol") + "://") if u.get("protocol") else "") + host + ("/" + path if path else "")
        q = [f"{x.get('key')}={x.get('value', '')}" for x in u.get("query") or [] if not x.get("disabled")]
        if q:
            raw += "?" + "&".join(q)
    params = kv(u.get("query"))
    pvars = [{"key": p["key"], "value": p["value"], "description": p["description"]} for p in kv(u.get("variable"))]
    return raw, params, pvars


def _pm_item(it):
    if "item" in it:
        f = empty_folder(it.get("name", "Folder"))
        f["description"] = _desc(it.get("description"))
        f["auth"] = _pm_auth(it.get("auth")) or {"type": "inherit"}
        f["scripts"] = {"pre": _script(it.get("event"), "prerequest"), "post": _script(it.get("event"), "test")}
        f["items"] = [_pm_item(x) for x in it.get("item", [])]
        return f
    rq = it.get("request") or {}
    if isinstance(rq, str):
        rq = {"url": rq, "method": "GET"}
    r = empty_request(it.get("name", "Request"), rq.get("method", "GET"))
    r["url"], r["params"], r["pathVariables"] = _pm_url(rq.get("url"))
    r["description"] = _desc(rq.get("description") or it.get("description"))
    r["headers"] = kv(rq.get("header") if isinstance(rq.get("header"), list) else [])
    r["auth"] = _pm_auth(rq.get("auth")) or {"type": "inherit"}
    body = rq.get("body") or {}
    mode = body.get("mode")
    if mode == "raw":
        r["body"]["mode"] = "raw"
        r["body"]["raw"] = body.get("raw", "")
        lang = ((body.get("options") or {}).get("raw") or {}).get("language")
        if not lang:
            ct = next((h["value"] for h in r["headers"] if h["key"].lower() == "content-type"), "")
            lang = "json" if "json" in ct or body.get("raw", "").strip().startswith(("{", "[")) else ("xml" if "xml" in ct else "text")
        r["body"]["language"] = lang
    elif mode == "urlencoded":
        r["body"]["mode"] = "urlencoded"
        r["body"]["urlencoded"] = kv(body.get("urlencoded"))
    elif mode == "formdata":
        r["body"]["mode"] = "formdata"
        r["body"]["formdata"] = [x for x in kv(body.get("formdata"))]
    elif mode == "graphql":
        g = body.get("graphql") or {}
        r["body"]["mode"] = "graphql"
        r["body"]["graphql"] = {"query": g.get("query", ""), "variables": g.get("variables", "")}
    r["scripts"] = {"pre": _script(it.get("event"), "prerequest"), "post": _script(it.get("event"), "test")}
    ppb = it.get("protocolProfileBehavior") or {}
    if "followRedirects" in ppb:
        r["settings"]["followRedirects"] = bool(ppb["followRedirects"])
    if "maxRedirects" in ppb:
        r["settings"]["maxRedirects"] = int(ppb["maxRedirects"])
    if "strictSSL" in ppb:
        r["settings"]["sslVerify"] = bool(ppb["strictSSL"])
    if "disableCookies" in ppb:
        r["settings"]["disableCookieJar"] = bool(ppb["disableCookies"])
    if "disableUrlEncoding" in ppb:
        r["settings"]["encodeUrl"] = not ppb["disableUrlEncoding"]
    return r


def from_postman(obj):
    info = obj.get("info") or {}
    c = empty_collection(info.get("name", "Imported Collection"))
    c["description"] = _desc(info.get("description"))
    c["auth"] = _pm_auth(obj.get("auth")) or {"type": "none"}
    c["scripts"] = {"pre": _script(obj.get("event"), "prerequest"), "post": _script(obj.get("event"), "test")}
    c["variables"] = kv(obj.get("variable"))
    c["items"] = [_pm_item(x) for x in obj.get("item", [])]
    return normalize_collection(c)


def from_postman_env(obj):
    return {"id": new_id("e_"), "name": obj.get("name", "Imported Environment"),
            "values": [{"key": v.get("key", ""), "value": "" if v.get("value") is None else str(v.get("value")),
                        "enabled": v.get("enabled", True), "secret": v.get("type") == "secret"}
                       for v in obj.get("values", [])]}


def to_postman(c):
    def auth(a):
        if not a or a.get("type") == "inherit":
            return None
        t = a["type"]
        if t == "none":
            return {"type": "noauth"}
        if t == "bearer":
            return {"type": "bearer", "bearer": [{"key": "token", "value": a.get("token", ""), "type": "string"}]}
        if t == "basic":
            return {"type": "basic", "basic": [{"key": "username", "value": a.get("username", "")}, {"key": "password", "value": a.get("password", "")}]}
        if t == "apikey":
            return {"type": "apikey", "apikey": [{"key": "key", "value": a.get("key", "")}, {"key": "value", "value": a.get("value", "")}, {"key": "in", "value": a.get("in", "header")}]}
        return None

    def ev(s):
        out = []
        if s.get("pre"):
            out.append({"listen": "prerequest", "script": {"type": "text/javascript", "exec": s["pre"].split("\n")}})
        if s.get("post"):
            out.append({"listen": "test", "script": {"type": "text/javascript", "exec": s["post"].split("\n")}})
        return out

    def kvs(lst):
        return [{"key": x["key"], "value": x["value"], "disabled": not x.get("enabled", True), "description": x.get("description", "")} for x in lst]

    def item(it):
        if it["type"] == "folder":
            o = {"name": it["name"], "description": it.get("description", ""), "item": [item(x) for x in it["items"]], "event": ev(it.get("scripts", {}))}
            a = auth(it.get("auth"))
            if a:
                o["auth"] = a
            return o
        b = it["body"]
        body = None
        if b["mode"] == "raw":
            body = {"mode": "raw", "raw": b["raw"], "options": {"raw": {"language": b.get("language", "text")}}}
        elif b["mode"] in ("urlencoded", "formdata"):
            body = {"mode": b["mode"], b["mode"]: kvs(b[b["mode"]])}
        elif b["mode"] == "graphql":
            body = {"mode": "graphql", "graphql": b["graphql"]}
        req = {"method": it["method"], "header": kvs(it["headers"]), "url": {"raw": it["url"], "query": kvs(it["params"]),
                                                                              "variable": [{"key": p["key"], "value": p["value"]} for p in it.get("pathVariables", [])]},
               "description": it.get("description", "")}
        if body:
            req["body"] = body
        a = auth(it.get("auth"))
        if a:
            req["auth"] = a
        s = it["settings"]
        return {"name": it["name"], "request": req, "event": ev(it.get("scripts", {})),
                "protocolProfileBehavior": {"followRedirects": s.get("followRedirects", True), "strictSSL": s.get("sslVerify", True),
                                            "maxRedirects": s.get("maxRedirects", 10), "disableCookies": s.get("disableCookieJar", False)}}

    out = {"info": {"name": c["name"], "description": c.get("description", ""),
                    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
           "item": [item(x) for x in c["items"]], "event": ev(c.get("scripts", {})),
           "variable": [{"key": v["key"], "value": v["value"]} for v in c.get("variables", [])]}
    a = auth(c.get("auth"))
    if a:
        out["auth"] = a
    return out


# ------------------------------------------------------------------ OpenAPI --
def _resolve(spec, node, depth=0):
    seen = 0
    while isinstance(node, dict) and "$ref" in node and seen < 20:
        ref = node["$ref"]
        seen += 1
        if not ref.startswith("#/"):
            return {}
        cur = spec
        for part in ref[2:].split("/"):
            part = part.replace("~1", "/").replace("~0", "~")
            cur = cur.get(part, {}) if isinstance(cur, dict) else {}
        node = cur
    return node


def sample_from_schema(spec, schema, depth=0):
    schema = _resolve(spec, schema)
    if not isinstance(schema, dict) or depth > 8:
        return None
    if "example" in schema:
        return schema["example"]
    if "examples" in schema and isinstance(schema["examples"], list) and schema["examples"]:
        return schema["examples"][0]
    if "default" in schema:
        return schema["default"]
    if "enum" in schema and schema["enum"]:
        return schema["enum"][0]
    if "allOf" in schema:
        out = {}
        for s in schema["allOf"]:
            v = sample_from_schema(spec, s, depth + 1)
            if isinstance(v, dict):
                out.update(v)
        return out
    for k in ("oneOf", "anyOf"):
        if k in schema and schema[k]:
            return sample_from_schema(spec, schema[k][0], depth + 1)
    t = schema.get("type")
    if isinstance(t, list):
        t = next((x for x in t if x != "null"), "string")
    if t == "object" or "properties" in schema:
        return {k: sample_from_schema(spec, v, depth + 1) for k, v in (schema.get("properties") or {}).items()}
    if t == "array":
        return [sample_from_schema(spec, schema.get("items", {}), depth + 1)]
    if t in ("integer", "number"):
        return 0
    if t == "boolean":
        return True
    fmt = schema.get("format", "")
    return {"date-time": "2026-01-01T00:00:00Z", "date": "2026-01-01", "email": "user@example.com",
            "uuid": "00000000-0000-0000-0000-000000000000", "uri": "https://example.com"}.get(fmt, "string")


def from_openapi(spec):
    info = spec.get("info") or {}
    c = empty_collection(info.get("title", "OpenAPI"))
    c["description"] = info.get("description", "")
    is_v2 = "swagger" in spec
    if is_v2:
        scheme = (spec.get("schemes") or ["https"])[0]
        base = f"{scheme}://{spec.get('host', 'localhost')}{spec.get('basePath', '')}"
    else:
        servers = spec.get("servers") or [{"url": "http://localhost"}]
        base = servers[0].get("url", "")
        for k, v in (servers[0].get("variables") or {}).items():
            base = base.replace("{" + k + "}", str(v.get("default", "")))
    c["variables"].append({"key": "baseUrl", "value": base.rstrip("/"), "enabled": True, "description": "API base URL"})

    # security -> collection auth
    schemes = spec.get("securityDefinitions") if is_v2 else (spec.get("components") or {}).get("securitySchemes")
    for name, s in (schemes or {}).items():
        s = _resolve(spec, s)
        t = s.get("type")
        if (t == "http" and s.get("scheme", "").lower() == "bearer") or t == "oauth2" or t == "openIdConnect":
            c["auth"] = {"type": "bearer", "token": "{{token}}"}
            c["variables"].append({"key": "token", "value": "", "enabled": True, "description": f"Token for {name}"})
            break
        if t == "basic" or (t == "http" and s.get("scheme", "").lower() == "basic"):
            c["auth"] = {"type": "basic", "username": "{{username}}", "password": "{{password}}"}
            break
        if t == "apiKey":
            c["auth"] = {"type": "apikey", "key": s.get("name", "X-API-Key"), "value": "{{apiKey}}", "in": "query" if s.get("in") == "query" else "header"}
            c["variables"].append({"key": "apiKey", "value": "", "enabled": True, "description": f"API key for {name}"})
            break

    folders = {}
    seen_vars = {v["key"] for v in c["variables"]}
    for path, ops in (spec.get("paths") or {}).items():
        ops = _resolve(spec, ops)
        common = ops.get("parameters", [])
        for method, op in ops.items():
            if method.lower() not in ("get", "post", "put", "patch", "delete", "head", "options"):
                continue
            op = op or {}
            r = empty_request(op.get("summary") or op.get("operationId") or f"{method.upper()} {path}", method.upper())
            r["description"] = op.get("description", "") or ""
            url_path = re.sub(r"\{([^}]+)\}", lambda m: "{{" + m.group(1) + "}}", path)
            query = []
            for p in common + op.get("parameters", []):
                p = _resolve(spec, p)
                loc = p.get("in")
                ex = p.get("example")
                if ex is None:
                    ex = sample_from_schema(spec, p.get("schema", p)) if (p.get("schema") or p.get("type")) else ""
                ex = "" if ex is None else (json.dumps(ex) if isinstance(ex, (dict, list)) else str(ex))
                if loc == "query":
                    query.append({"key": p.get("name"), "value": ex, "enabled": bool(p.get("required", True)) or True,
                                  "description": p.get("description", "")})
                elif loc == "header":
                    r["headers"].append({"key": p.get("name"), "value": ex, "enabled": True, "description": p.get("description", "")})
                elif loc == "path" and p.get("name") not in seen_vars:
                    seen_vars.add(p.get("name"))
                    c["variables"].append({"key": p.get("name"), "value": ex or "1", "enabled": True, "description": p.get("description", "")})
                elif loc == "body" and is_v2:
                    r["body"] = {**r["body"], "mode": "raw", "language": "json",
                                 "raw": json.dumps(sample_from_schema(spec, p.get("schema", {})), indent=2)}
                elif loc == "formData" and is_v2:
                    r["body"]["mode"] = "urlencoded"
                    r["body"]["urlencoded"].append({"key": p.get("name"), "value": ex, "enabled": True, "description": ""})
            r["params"] = query
            r["url"] = "{{baseUrl}}" + url_path + ("?" + "&".join(f"{q['key']}={q['value']}" for q in query) if query else "")
            rb = _resolve(spec, op.get("requestBody")) if not is_v2 else None
            if rb:
                content = rb.get("content") or {}
                ct = next((k for k in content if "json" in k), None) or next(iter(content), None)
                if ct:
                    media = content[ct] or {}
                    ex = media.get("example")
                    if ex is None and media.get("examples"):
                        ex = _resolve(spec, next(iter(media["examples"].values()))).get("value")
                    if ex is None:
                        ex = sample_from_schema(spec, media.get("schema", {}))
                    if "x-www-form-urlencoded" in ct and isinstance(ex, dict):
                        r["body"]["mode"] = "urlencoded"
                        r["body"]["urlencoded"] = [{"key": k, "value": str(v), "enabled": True, "description": ""} for k, v in ex.items()]
                    elif "multipart" in ct and isinstance(ex, dict):
                        r["body"]["mode"] = "formdata"
                        r["body"]["formdata"] = [{"key": k, "value": str(v), "enabled": True, "description": ""} for k, v in ex.items()]
                    else:
                        r["body"]["mode"] = "raw"
                        r["body"]["language"] = "json" if "json" in ct else ("xml" if "xml" in ct else "text")
                        r["body"]["raw"] = json.dumps(ex, indent=2) if not isinstance(ex, str) else ex
                    r["headers"].append({"key": "Content-Type", "value": ct, "enabled": True, "description": ""})
            if op.get("security") == []:
                r["auth"] = {"type": "none"}
            tag = (op.get("tags") or [None])[0]
            if tag:
                if tag not in folders:
                    folders[tag] = empty_folder(tag)
                    c["items"].append(folders[tag])
                folders[tag]["items"].append(r)
            else:
                c["items"].append(r)
    return normalize_collection(c)


# ------------------------------------------------------------------- Apidog --
def from_apidog(obj):
    """Best-effort import of Apidog native project export (apidogProject)."""
    info = obj.get("info") or {}
    c = empty_collection(info.get("name") or obj.get("name") or "Apidog Project")
    c["description"] = info.get("description", "")
    envs = []
    for e in obj.get("environments") or []:
        base = e.get("baseUrl") or ((e.get("baseUrls") or {}).get("default") if isinstance(e.get("baseUrls"), dict) else "")
        values = [{"key": "baseUrl", "value": base or "", "enabled": True}]
        for v in e.get("variables") or []:
            values.append({"key": v.get("name", ""), "value": str(v.get("value", "") or v.get("initialValue", "")), "enabled": True})
        envs.append({"id": new_id("e_"), "name": e.get("name", "Apidog env"), "values": values})
    if not any(v["key"] == "baseUrl" for v in c["variables"]):
        c["variables"].append({"key": "baseUrl", "value": "", "enabled": True, "description": "Base URL"})

    def conv(node):
        api = node.get("api")
        if api:
            r = empty_request(node.get("name") or api.get("name") or api.get("path", "Request"), (api.get("method") or "get").upper())
            r["description"] = api.get("description", "") or ""
            path = re.sub(r"\{([^}]+)\}", lambda m: "{{" + m.group(1) + "}}", api.get("path", ""))
            params = api.get("parameters") or {}
            q = [{"key": p.get("name"), "value": str(p.get("example", "") or ""), "enabled": p.get("enable", True), "description": p.get("description", "")}
                 for p in params.get("query", [])]
            r["params"] = q
            for p in params.get("path", []):
                if not any(v["key"] == p.get("name") for v in c["variables"]):
                    c["variables"].append({"key": p.get("name"), "value": str(p.get("example", "") or "1"), "enabled": True, "description": p.get("description", "")})
            r["headers"] = [{"key": p.get("name"), "value": str(p.get("example", "") or ""), "enabled": p.get("enable", True), "description": ""}
                            for p in params.get("header", [])]
            qs = "&".join(f"{x['key']}={x['value']}" for x in q if x["enabled"])
            r["url"] = "{{baseUrl}}" + path + ("?" + qs if qs else "")
            rb = api.get("requestBody") or {}
            rtype = rb.get("type", "none")
            if "json" in rtype:
                ex = rb.get("example")
                if ex is None and rb.get("examples"):
                    ex = rb["examples"][0].get("value")
                if ex is None and rb.get("jsonSchema"):
                    ex = sample_from_schema(obj, rb["jsonSchema"])
                r["body"].update({"mode": "raw", "language": "json", "raw": ex if isinstance(ex, str) else json.dumps(ex or {}, indent=2)})
            elif "urlencoded" in rtype or "form-data" in rtype:
                mode = "urlencoded" if "urlencoded" in rtype else "formdata"
                r["body"]["mode"] = mode
                r["body"][mode] = [{"key": p.get("name"), "value": str(p.get("example", "") or ""), "enabled": True, "description": ""}
                                   for p in rb.get("parameters", [])]
            elif rtype in ("raw", "text/plain", "application/xml"):
                r["body"].update({"mode": "raw", "language": "xml" if "xml" in rtype else "text", "raw": str(rb.get("data", "") or rb.get("example", ""))})
            return r
        f = empty_folder(node.get("name", "Folder"))
        f["items"] = [conv(x) for x in node.get("items", [])]
        return f

    for top in obj.get("apiCollection") or []:
        items = [conv(x) for x in top.get("items", [])]
        if top.get("name") and top.get("name") not in ("Root", "根目录"):
            f = empty_folder(top["name"])
            f["items"] = items
            c["items"].append(f)
        else:
            c["items"].extend(items)
    return {"collections": [normalize_collection(c)], "environments": envs, "format": "Apidog"}


# ----------------------------------------------------------------- Insomnia --
def from_insomnia(obj):
    res = obj.get("resources", [])
    ws = next((r for r in res if r.get("_type") == "workspace"), {})
    c = empty_collection(ws.get("name", "Insomnia Import"))
    nodes = {}
    for r in res:
        if r.get("_type") == "request_group":
            f = empty_folder(r.get("name", "Folder"))
            f["description"] = r.get("description", "")
            nodes[r["_id"]] = f
        elif r.get("_type") == "request":
            q = empty_request(r.get("name", "Request"), r.get("method", "GET"))
            q["url"] = re.sub(r"\{\{\s*_\.", "{{", r.get("url", ""))
            q["description"] = r.get("description", "")
            q["headers"] = [{"key": h.get("name"), "value": h.get("value", ""), "enabled": not h.get("disabled"), "description": ""} for h in r.get("headers", [])]
            q["params"] = [{"key": h.get("name"), "value": h.get("value", ""), "enabled": not h.get("disabled"), "description": ""} for h in r.get("parameters", [])]
            if q["params"]:
                qs = "&".join(f"{p['key']}={p['value']}" for p in q["params"] if p["enabled"])
                q["url"] += ("&" if "?" in q["url"] else "?") + qs
            b = r.get("body") or {}
            mt = b.get("mimeType", "")
            if "text" in b:
                q["body"].update({"mode": "raw", "raw": re.sub(r"\{\{\s*_\.", "{{", b["text"]), "language": "json" if "json" in mt else ("xml" if "xml" in mt else "text")})
            elif "params" in b:
                mode = "urlencoded" if "urlencoded" in mt else "formdata"
                q["body"]["mode"] = mode
                q["body"][mode] = [{"key": p.get("name"), "value": p.get("value", ""), "enabled": not p.get("disabled"), "description": ""} for p in b["params"]]
            a = r.get("authentication") or {}
            if a.get("type") == "bearer":
                q["auth"] = {"type": "bearer", "token": a.get("token", "")}
            elif a.get("type") == "basic":
                q["auth"] = {"type": "basic", "username": a.get("username", ""), "password": a.get("password", "")}
            nodes[r["_id"]] = q
    for r in res:
        if r.get("_id") in nodes:
            parent = nodes.get(r.get("parentId"))
            (parent["items"] if parent and parent["type"] == "folder" else c["items"]).append(nodes[r["_id"]])
    envs = []
    for r in res:
        if r.get("_type") == "environment" and r.get("data"):
            envs.append({"id": new_id("e_"), "name": r.get("name", "Insomnia env"),
                         "values": [{"key": k, "value": v if isinstance(v, str) else json.dumps(v), "enabled": True} for k, v in r["data"].items()]})
    return {"collections": [normalize_collection(c)], "environments": envs, "format": "Insomnia"}


# ---------------------------------------------------------------------- HAR --
def from_har(obj, filename=""):
    c = empty_collection((filename or "HAR import").rsplit(".", 1)[0])
    for e in obj["log"]["entries"]:
        rq = e.get("request", {})
        u = rq.get("url", "")
        parts = urlsplit(u)
        r = empty_request(f"{rq.get('method', 'GET')} {parts.path or '/'}", rq.get("method", "GET"))
        r["url"] = u
        r["params"] = [{"key": k, "value": v, "enabled": True, "description": ""} for k, v in parse_qsl(parts.query, keep_blank_values=True)]
        r["headers"] = [{"key": h["name"], "value": h.get("value", ""), "enabled": True, "description": ""}
                        for h in rq.get("headers", []) if not h["name"].startswith(":") and h["name"].lower() not in ("content-length", "host")]
        pd = rq.get("postData")
        if pd:
            if pd.get("params"):
                r["body"]["mode"] = "urlencoded"
                r["body"]["urlencoded"] = [{"key": p["name"], "value": p.get("value", ""), "enabled": True, "description": ""} for p in pd["params"]]
            else:
                mt = pd.get("mimeType", "")
                r["body"].update({"mode": "raw", "raw": pd.get("text", ""), "language": "json" if "json" in mt else "text"})
        c["items"].append(r)
    return normalize_collection(c)


# --------------------------------------------------------------------- cURL --
def parse_curl(cmd):
    cmd = cmd.replace("\\\r\n", " ").replace("\\\n", " ").strip()
    tokens = shlex.split(cmd)
    if tokens and tokens[0] == "curl":
        tokens = tokens[1:]
    r = empty_request("cURL request")
    data = []
    method = None
    i = 0
    while i < len(tokens):
        t = tokens[i]
        nxt = tokens[i + 1] if i + 1 < len(tokens) else ""
        if t in ("-X", "--request"):
            method = nxt.upper(); i += 2; continue
        if t in ("-H", "--header"):
            k, _, v = nxt.partition(":")
            r["headers"].append({"key": k.strip(), "value": v.strip(), "enabled": True, "description": ""}); i += 2; continue
        if t in ("-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode"):
            data.append(nxt); i += 2; continue
        if t in ("-u", "--user"):
            u, _, p = nxt.partition(":")
            r["auth"] = {"type": "basic", "username": u, "password": p}; i += 2; continue
        if t in ("-k", "--insecure"):
            r["settings"]["sslVerify"] = False; i += 1; continue
        if t in ("-L", "--location"):
            i += 1; continue
        if t == "--url":
            r["url"] = nxt; i += 2; continue
        if t.startswith("-"):
            i += 2 if t in ("-o", "--output", "-A", "--user-agent", "-e", "--referer", "-b", "--cookie", "--connect-timeout", "-m", "--max-time") else 1
            continue
        if not r["url"]:
            r["url"] = t
        i += 1
    if data:
        body = "&".join(data)
        ct = next((h["value"] for h in r["headers"] if h["key"].lower() == "content-type"), "")
        if "x-www-form-urlencoded" in ct or (not ct and "=" in body and not body.strip().startswith(("{", "["))):
            r["body"]["mode"] = "urlencoded"
            r["body"]["urlencoded"] = [{"key": k, "value": v, "enabled": True, "description": ""} for k, v in parse_qsl(body, keep_blank_values=True)]
        else:
            r["body"].update({"mode": "raw", "raw": body, "language": "json" if body.strip().startswith(("{", "[")) else "text"})
    r["method"] = method or ("POST" if data else "GET")
    parts = urlsplit(r["url"])
    r["params"] = [{"key": k, "value": v, "enabled": True, "description": ""} for k, v in parse_qsl(parts.query, keep_blank_values=True)]
    r["name"] = f"{r['method']} {parts.path or '/'}"
    return r


def from_curl(text, filename=""):
    c = empty_collection((filename or "cURL import").rsplit(".", 1)[0])
    chunks = [("curl " + x).strip() for x in re.split(r"(?:^|\n)\s*curl\s", "\n" + text) if x.strip()]
    for ch in chunks:
        c["items"].append(parse_curl(ch))
    return normalize_collection(c)
