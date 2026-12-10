"""File-based workspace storage (collections, environments, datafiles, runs)."""
import json
import os
import shutil
import threading
import time
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.environ.get("K6STUDIO_DATA", os.path.join(ROOT, "data"))
_lock = threading.RLock()


def new_id(prefix=""):
    return prefix + uuid.uuid4().hex[:12]


def _dir(kind):
    d = os.path.join(DATA_DIR, kind)
    os.makedirs(d, exist_ok=True)
    return d


# Windows: a file that was just written is often briefly locked by the antivirus scanner (Defender) or by
# another thread reading it, and os.replace / open then fail with PermissionError (WinError 5 / 32).
# Retry for up to ~3 s instead of failing the request.
_RETRIES, _RETRY_SLEEP = 60, 0.05


def _read(path, default=None):
    for i in range(_RETRIES):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except (FileNotFoundError, NotADirectoryError, IsADirectoryError):
            return default
        except json.JSONDecodeError:
            if i >= 3:  # half-written by a concurrent writer: retry briefly, then give up
                return default
        except PermissionError:
            if i == _RETRIES - 1:
                raise
        time.sleep(_RETRY_SLEEP)
    return default


def _write(path, obj):
    tmp = f"{path}.{threading.get_ident()}.tmp"  # one temp file per thread: concurrent saves never collide
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    for i in range(_RETRIES):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if i == _RETRIES - 1:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
                raise
            time.sleep(_RETRY_SLEEP)


# ----------------------------------------------------------------- generic --
def list_items(kind):
    out = []
    d = _dir(kind)
    for fn in os.listdir(d):
        if fn.endswith(".json"):
            obj = _read(os.path.join(d, fn))
            if obj:
                out.append(obj)
    out.sort(key=lambda o: o.get("updatedAt", 0), reverse=True)
    return out


def get_item(kind, item_id):
    if not item_id or "/" in item_id or ".." in item_id:
        return None
    return _read(os.path.join(_dir(kind), item_id + ".json"))


def save_item(kind, obj):
    with _lock:
        obj.setdefault("id", new_id())
        obj["updatedAt"] = time.time()
        _write(os.path.join(_dir(kind), obj["id"] + ".json"), obj)
        return obj


def delete_item(kind, item_id):
    p = os.path.join(_dir(kind), item_id + ".json")
    if os.path.exists(p):
        os.remove(p)
        return True
    return False


# -------------------------------------------------------------- model utils --
def empty_request(name="New Request", method="GET", url=""):
    return {
        "id": new_id("r_"), "type": "request", "name": name, "method": method, "url": url,
        "description": "", "params": [], "pathVariables": [], "headers": [],
        "auth": {"type": "inherit"},
        "body": {"mode": "none", "raw": "", "language": "json", "urlencoded": [], "formdata": [],
                 "graphql": {"query": "", "variables": ""}},
        "scripts": {"pre": "", "post": ""},
        "settings": {"followRedirects": True, "maxRedirects": 10, "sslVerify": True, "timeout": 0,
                     "encodeUrl": True, "disableCookieJar": False},
    }


def empty_folder(name="New Folder"):
    return {"id": new_id("f_"), "type": "folder", "name": name, "description": "", "auth": {"type": "inherit"},
            "scripts": {"pre": "", "post": ""}, "items": []}


def empty_collection(name="New Collection"):
    return {"id": new_id("c_"), "name": name, "description": "", "auth": {"type": "none"},
            "scripts": {"pre": "", "post": ""}, "variables": [], "items": []}


def normalize_request(r):
    base = empty_request()
    for k, v in base.items():
        if k not in r or r[k] is None:
            r[k] = v
    for k, v in base["body"].items():
        r["body"].setdefault(k, v)
    for k, v in base["settings"].items():
        r["settings"].setdefault(k, v)
    r["scripts"].setdefault("pre", "")
    r["scripts"].setdefault("post", "")
    r["method"] = (r.get("method") or "GET").upper()
    return r


def normalize_tree(items):
    for it in items:
        if it.get("type") == "folder":
            it.setdefault("id", new_id("f_"))
            it.setdefault("description", "")
            it.setdefault("auth", {"type": "inherit"})
            it.setdefault("scripts", {"pre": "", "post": ""})
            normalize_tree(it.setdefault("items", []))
        else:
            it["type"] = "request"
            it.setdefault("id", new_id("r_"))
            normalize_request(it)
    return items


def normalize_collection(c):
    c.setdefault("id", new_id("c_"))
    c.setdefault("name", "Untitled")
    c.setdefault("description", "")
    c.setdefault("auth", {"type": "none"})
    c.setdefault("scripts", {"pre": "", "post": ""})
    c.setdefault("variables", [])
    normalize_tree(c.setdefault("items", []))
    return c


def walk_requests(items, parents=()):
    """Yield (request, [ancestor folders]) in tree order."""
    for it in items:
        if it.get("type") == "folder":
            yield from walk_requests(it.get("items", []), parents + (it,))
        else:
            yield it, list(parents)


def reassign_ids(items):
    for it in items:
        it["id"] = new_id("f_" if it.get("type") == "folder" else "r_")
        if it.get("type") == "folder":
            reassign_ids(it.get("items", []))


# --------------------------------------------------------------------- runs --
def runs_dir():
    return _dir("runs")


def run_path(run_id, *parts):
    return os.path.join(runs_dir(), run_id, *parts)


def list_runs(collection_id=None):
    out = []
    d = runs_dir()
    for rid in os.listdir(d):
        meta = _read(os.path.join(d, rid, "meta.json"))
        if meta and (not collection_id or meta.get("collectionId") == collection_id):
            out.append(meta)
    out.sort(key=lambda m: m.get("startedAt", 0), reverse=True)
    return out


def next_run_number(collection_id):
    nums = [m.get("number", 0) for m in list_runs(collection_id)]
    return (max(nums) if nums else 0) + 1


def read_json(path, default=None):
    return _read(path, default)


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    _write(path, obj)


def delete_run(run_id):
    p = run_path(run_id)
    if os.path.isdir(p) and os.path.dirname(os.path.abspath(p)) == os.path.abspath(runs_dir()):
        shutil.rmtree(p)
        return True
    return False
