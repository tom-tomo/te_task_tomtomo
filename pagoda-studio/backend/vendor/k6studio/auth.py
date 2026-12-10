"""UI login for KLA6 when it is served on the network (controller mode).

Users live in data/users.json with salted password hashes (werkzeug, which ships with Flask).
Login is required as soon as at least one user exists; serving on a non-localhost address
without any user is refused by `k6s serve` (see cli.py).
"""
import os
import secrets
import threading
import time

from werkzeug.security import check_password_hash, generate_password_hash

from . import store

_lock = threading.Lock()
_fails = {}  # remote addr -> [count, first_ts]  (simple brute-force throttle)
MAX_FAILS, FAIL_WINDOW = 10, 300


def _path():
    return os.path.join(store.DATA_DIR, "users.json")


def list_users():
    return store.read_json(_path(), []) or []


def enabled():
    return bool(list_users())


def set_user(username, password):
    username = (username or "").strip()
    if not username or len(password or "") < 8:
        raise ValueError("username is required and the password needs at least 8 characters")
    with _lock:
        users = [u for u in list_users() if u["username"] != username]
        users.append({"username": username, "hash": generate_password_hash(password), "createdAt": time.time()})
        store.write_json(_path(), users)


def remove_user(username):
    with _lock:
        users = list_users()
        rest = [u for u in users if u["username"] != username]
        store.write_json(_path(), rest)
        return len(rest) != len(users)


def verify(username, password, remote="?"):
    """Returns True when the credentials match. Throttles repeated failures per client address."""
    now = time.time()
    f = _fails.get(remote)
    if f and now - f[1] < FAIL_WINDOW and f[0] >= MAX_FAILS:
        return False
    for u in list_users():
        if u["username"] == username and check_password_hash(u["hash"], password or ""):
            _fails.pop(remote, None)
            return True
    if not f or now - f[1] >= FAIL_WINDOW:
        _fails[remote] = [1, now]
    else:
        f[0] += 1
    return False


def secret_key():
    """Stable Flask session key, generated once per workspace."""
    p = os.path.join(store.DATA_DIR, "secret_key")
    try:
        with open(p, "r", encoding="utf-8") as f:
            k = f.read().strip()
            if k:
                return k
    except FileNotFoundError:
        pass
    os.makedirs(store.DATA_DIR, exist_ok=True)
    k = secrets.token_hex(32)
    with open(p, "w", encoding="utf-8") as f:
        f.write(k)
    return k
