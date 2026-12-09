"""Start the backend: python -m pagoda_backend --port 5700 [--token TOKEN]

The Tauri shell passes --port and --token. When stdin closes (the shell quit
or crashed) the server exits, so no orphan process is left behind.
"""
from __future__ import annotations

import argparse
import os
import sys
import threading

from .app import create_app


def _exit_when_parent_dies() -> None:
    try:
        sys.stdin.read()
    finally:
        os._exit(0)


def main() -> None:
    parser = argparse.ArgumentParser(prog="pagoda_backend")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5700)
    parser.add_argument("--token", default=os.environ.get("PAGODA_TOKEN"))
    parser.add_argument("--watch-stdin", action="store_true", help="exit when stdin closes (used by the app shell)")
    args = parser.parse_args()
    if args.watch_stdin:
        threading.Thread(target=_exit_when_parent_dies, daemon=True).start()
    app = create_app(token=args.token)
    print(f"PAGODA_BACKEND_READY http://{args.host}:{args.port}", flush=True)
    app.run(host=args.host, port=args.port, threaded=True, use_reloader=False)


if __name__ == "__main__":
    main()
