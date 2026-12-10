"""Cross-platform k6 process control (macOS / Linux / Windows).

k6 is started with its REST API on a private localhost port, so pausing, resuming and stopping
work the same everywhere — no POSIX signals needed (os.killpg / SIGINT do not exist on Windows).
"""
import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

IS_WINDOWS = os.name == "nt"

# k6 execution status codes reported by GET /v1/status
STATUS_PAUSED_BEFORE_RUN = 4


def free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def popen(cmd, cwd, env, **kw):
    """Start k6 in its own process group / session so Ctrl+C in our console does not reach it directly."""
    if IS_WINDOWS:
        kw["creationflags"] = kw.get("creationflags", 0) | subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kw["start_new_session"] = True
    return subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, encoding="utf-8", errors="replace", bufsize=1, **kw)


def _rest(port, method="GET", attrs=None, timeout=3):
    url = f"http://127.0.0.1:{port}/v1/status"
    data = None
    headers = {}
    if attrs is not None:
        data = json.dumps({"data": {"type": "status", "id": "default", "attributes": attrs}}).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode() or "{}").get("data", {}).get("attributes", {})


def status(port):
    """k6 status attributes, or None while the REST API is not up (yet / anymore)."""
    try:
        return _rest(port)
    except (urllib.error.URLError, OSError, ValueError):
        return None


def wait_paused(port, proc, timeout=600):
    """Wait until k6 has initialised its VUs and is waiting to be resumed. Returns (ok, message)."""
    t0 = time.time()
    while time.time() - t0 < timeout:
        if proc.poll() is not None:
            return False, f"k6 exited with code {proc.returncode} while initialising"
        st = status(port)
        if st and st.get("paused") and int(st.get("status", 0)) >= STATUS_PAUSED_BEFORE_RUN:
            return True, ""
        time.sleep(0.2)
    return False, "timed out waiting for k6 to initialise"


def resume(port):
    _rest(port, "PATCH", {"paused": False})


def stop(proc, port=None, grace=8):
    """Graceful stop: REST API first, then a console break / SIGINT, then kill after `grace` seconds."""
    if proc is None or proc.poll() is not None:
        return
    done = False
    if port:
        try:
            _rest(port, "PATCH", {"stopped": True})
            done = True
        except (urllib.error.URLError, OSError, ValueError):
            pass
    if not done:
        try:
            if IS_WINDOWS:
                proc.send_signal(signal.CTRL_BREAK_EVENT)
            else:
                os.killpg(proc.pid, signal.SIGINT)
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass

    def hard_kill():
        time.sleep(grace)
        if proc.poll() is None:
            proc.kill()
    threading.Thread(target=hard_kill, daemon=True).start()


def k6_binary_names():
    return ["k6.exe", "k6"] if IS_WINDOWS else ["k6"]


def python_exe():
    return sys.executable
