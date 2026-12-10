"""Run KLA6 (vendor/k6studio) inside the Pagoda backend and dress it for the API module.

KLA6 keeps its own Flask app, routes and file storage. We start it on a second
local port and the UI shows it in the API module. In embed mode the page gets a
Pagoda stylesheet and a small script that forwards downloads and new windows
to the Pagoda shell, which owns the native save dialog and the system browser.
"""
from __future__ import annotations

import os
import sys
import threading
from pathlib import Path

from flask import Response, request

VENDOR = Path(__file__).resolve().parent.parent / "vendor"
EMBED = Path(__file__).resolve().parent / "embed"

_state: dict = {}


def _extend_path() -> None:
    """Apps started from Finder get a bare PATH; add the usual Homebrew/user bins so k6 is found."""
    extra = ["/opt/homebrew/bin", "/usr/local/bin", str(Path.home() / ".local/bin")]
    parts = os.environ.get("PATH", "").split(os.pathsep)
    os.environ["PATH"] = os.pathsep.join(parts + [p for p in extra if p not in parts])


def load(data_dir: str | os.PathLike):
    """Import KLA6 with its data under <data_dir>/kla6 and return its Flask app (idempotent)."""
    if "app" in _state:
        return _state["app"]
    _extend_path()
    os.environ.setdefault("K6STUDIO_DATA", str(Path(data_dir) / "kla6"))
    if str(VENDOR) not in sys.path:
        sys.path.insert(0, str(VENDOR))
    from k6studio import server  # noqa: PLC0415 - must follow the env setup above

    kapp = server.app

    @kapp.before_request
    def _pagoda_embed():
        if request.path == "/" and request.args.get("embed") == "pagoda":
            html = (Path(server.STATIC) / "index.html").read_text("utf-8")
            html = html.replace("</head>", '  <link rel="stylesheet" href="/pagoda/embed.css">\n</head>', 1)
            html = html.replace("<script>App.boot();</script>", '<script src="/pagoda/embed.js"></script>\n  <script>App.boot();</script>', 1)
            return Response(html, mimetype="text/html", headers={"Cache-Control": "no-store"})
        if request.path in ("/pagoda/embed.css", "/pagoda/embed.js"):
            name = request.path.rsplit("/", 1)[1]
            mime = "text/css" if name.endswith(".css") else "application/javascript"
            return Response((EMBED / name).read_text("utf-8"), mimetype=mime, headers={"Cache-Control": "no-store"})
        return None

    _state["app"] = kapp
    _state["server"] = server
    return kapp


def start(data_dir: str | os.PathLike, port: int) -> str:
    """Serve KLA6 on 127.0.0.1:<port> in a background thread and return its base URL."""
    load(data_dir)
    server = _state["server"]
    thread = threading.Thread(target=server.serve, kwargs={"host": "127.0.0.1", "port": port}, daemon=True, name="kla6")
    thread.start()
    url = f"http://127.0.0.1:{port}"
    _state["url"] = url
    return url


def info() -> dict:
    if "server" not in _state:
        return {"available": False}
    from k6studio import runner, version  # noqa: PLC0415

    k6 = runner.k6_info()
    return {
        "available": "url" in _state,
        "url": _state.get("url"),
        "version": version.__version__,
        "k6": k6.get("version"),
        "k6_path": k6.get("path"),
    }
