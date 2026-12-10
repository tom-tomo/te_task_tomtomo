"""HTTP API used by the Pagoda Studio UI.

The Tauri shell starts this server on 127.0.0.1 with a random port and a
random token; every /api request must carry that token in X-Pagoda-Token.
"""
from __future__ import annotations

import hmac
import platform
import sys

from flask import Flask, jsonify, request

from pathlib import Path

from . import __version__, ai, kla6_bridge, workspace
from .settings import SettingsStore


def create_app(store: SettingsStore | None = None, token: str | None = None) -> Flask:
    app = Flask(__name__)
    store = store or SettingsStore()

    @app.after_request
    def _cors(resp):
        # The UI runs on tauri://localhost (or the Vite dev server); it is the only caller.
        resp.headers["Access-Control-Allow-Origin"] = request.headers.get("Origin", "*")
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Pagoda-Token"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        return resp

    @app.before_request
    def _auth():
        if request.method == "OPTIONS":
            return ("", 204)
        if token and request.path.startswith("/api/"):
            sent = request.headers.get("X-Pagoda-Token", "")
            if not hmac.compare_digest(sent, token):
                return jsonify(error="unauthorized"), 401
        return None

    @app.errorhandler(Exception)
    def _error(exc):
        status = getattr(exc, "code", 500)
        if not isinstance(status, int):
            status = 500
        if isinstance(exc, (FileNotFoundError, PermissionError, ValueError)):
            status = 400
        return jsonify(error=str(exc)), status

    # ---- system ------------------------------------------------------------
    @app.get("/api/health")
    def health():
        import robot

        return jsonify(
            status="ok",
            version=__version__,
            python=sys.version.split()[0],
            robotframework=robot.__version__ if hasattr(robot, "__version__") else robot.version.VERSION,
            platform=platform.system(),
        )

    # ---- workspace ---------------------------------------------------------
    @app.get("/api/workspace")
    def get_workspace():
        root = store.load().get("workspace")
        if not root:
            return jsonify(workspace=None)
        try:
            return jsonify(workspace=workspace.scan(root))
        except FileNotFoundError:
            return jsonify(workspace=None, missing=root)

    @app.post("/api/workspace")
    def open_workspace():
        path = (request.get_json(silent=True) or {}).get("path", "").strip()
        if not path:
            raise ValueError("Choose a folder")
        data = workspace.scan(path)
        recent = [data["root"]] + [p for p in store.load()["recent_workspaces"] if p != data["root"]]
        store.save({"workspace": data["root"], "recent_workspaces": recent[:8]})
        return jsonify(workspace=data)

    @app.get("/api/workspace/file")
    def workspace_file():
        root = store.load().get("workspace")
        if not root:
            raise ValueError("No workspace open")
        return jsonify(path=request.args["path"], content=workspace.read_file(root, request.args["path"]))

    # ---- API module (KLA6) -------------------------------------------------
    @app.get("/api/kla6")
    def kla6_info():
        return jsonify(kla6_bridge.info())

    @app.post("/api/files/save")
    def save_file():
        # Called after the user picked the target in the native save dialog.
        body = request.get_json(silent=True) or {}
        target = Path(body.get("path", ""))
        if not target.is_absolute() or not target.parent.is_dir():
            raise ValueError("Choose a valid file location")
        target.write_text(body.get("content", ""), "utf-8")
        return jsonify(saved=str(target))

    # ---- settings ----------------------------------------------------------
    def _public_settings() -> dict:
        data = store.load()
        for name in data["ai"]["providers"]:
            data["ai"]["providers"][name]["has_key"] = bool(store.get_secret(ai.secret_name(name)))
        data["ai"]["claude_models"] = ai.CLAUDE_MODELS
        data["ai"]["efforts"] = ai.EFFORTS
        data["secret_storage"] = store.secret_storage()
        return data

    @app.get("/api/settings")
    def get_settings():
        return jsonify(_public_settings())

    @app.put("/api/settings/ai")
    def put_ai_settings():
        body = request.get_json(silent=True) or {}
        current = store.load()["ai"]
        update: dict = {}
        if body.get("active_provider"):
            if body["active_provider"] not in current["providers"]:
                raise ValueError("Unknown provider")
            update["active_provider"] = body["active_provider"]
        providers = {}
        for name, cfg in (body.get("providers") or {}).items():
            if name not in current["providers"]:
                raise ValueError(f"Unknown provider: {name}")
            cfg = dict(cfg)
            if "api_key" in cfg:  # empty string clears the key
                store.set_secret(ai.secret_name(name), cfg.pop("api_key") or None)
            cfg.pop("has_key", None)
            providers[name] = cfg
        if providers:
            update["providers"] = providers
        store.save({"ai": update})
        return jsonify(_public_settings())

    @app.post("/api/ai/test")
    def ai_test():
        provider = (request.get_json(silent=True) or {}).get("provider")
        try:
            result = ai.complete(store, "Reply with exactly: Pagoda Studio is connected.", provider=provider, max_tokens=2000)
        except ai.AIError as exc:
            return jsonify(ok=False, error=str(exc)), 200
        return jsonify(ok=True, provider=result.provider, model=result.model, reply=result.text.strip())

    return app
