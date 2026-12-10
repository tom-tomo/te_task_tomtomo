"""Start the backend: python -m pagoda_backend --port 5700 [--token TOKEN]

The Tauri shell passes --port and --token. When stdin closes (the shell quit
or crashed) the server exits, so no orphan process is left behind.
"""
from __future__ import annotations

import argparse
import os
import socket
import sys
import threading

from . import kla6_bridge
from .app import create_app
from .settings import SettingsStore


def _exit_when_parent_dies() -> None:
    try:
        sys.stdin.read()
    finally:
        os._exit(0)


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main() -> None:
    parser = argparse.ArgumentParser(prog="pagoda_backend")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5700)
    parser.add_argument("--token", default=os.environ.get("PAGODA_TOKEN"))
    parser.add_argument("--no-kla6", action="store_true", help="do not start the KLA6 API tooling")
    parser.add_argument("--kla6-port", type=int, default=0, help="port for KLA6 (default: a free one)")
    parser.add_argument("--watch-stdin", action="store_true", help="exit when stdin closes (used by the app shell)")
    args = parser.parse_args()
    if args.watch_stdin:
        threading.Thread(target=_exit_when_parent_dies, daemon=True).start()
    store = SettingsStore()
    if not args.no_kla6:
        url = kla6_bridge.start(store.data_dir, args.kla6_port or _free_port())
        print(f"KLA6 at {url}", flush=True)
    app = create_app(store, token=args.token)
    print(f"PAGODA_BACKEND_READY http://{args.host}:{args.port}", flush=True)
    app.run(host=args.host, port=args.port, threaded=True, use_reloader=False)


if __name__ == "__main__":
    main()
