"""Persistent app settings and secret storage.

Settings live in a JSON file in the user's data directory
(~/Library/Application Support/PagodaStudio on macOS). API keys are kept in
the OS keychain through `keyring`; when no keychain backend exists (CI,
headless Linux) they fall back to a separate secrets file with 0600 rights.
"""
from __future__ import annotations

import json
import os
import threading
from copy import deepcopy
from pathlib import Path
from typing import Any

from platformdirs import user_data_dir

APP_NAME = "PagodaStudio"
KEYRING_SERVICE = "pagoda-studio"

DEFAULTS: dict[str, Any] = {
    "workspace": None,
    "recent_workspaces": [],
    "ai": {
        "active_provider": "anthropic",
        "providers": {
            "anthropic": {"model": "claude-opus-5-5", "effort": "medium"},
            "openai_compatible": {
                "label": "OpenAI-compatible",
                "base_url": "https://api.openai.com/v1",
                "model": "",
            },
        },
    },
}


def _deep_merge(base: dict, extra: dict) -> dict:
    out = deepcopy(base)
    for key, value in extra.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _deep_merge(out[key], value)
        else:
            out[key] = value
    return out


class SettingsStore:
    def __init__(self, data_dir: str | os.PathLike | None = None):
        self.data_dir = Path(data_dir or os.environ.get("PAGODA_DATA_DIR") or user_data_dir(APP_NAME, appauthor=False))
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.path = self.data_dir / "settings.json"
        self._secrets_path = self.data_dir / "secrets.json"
        self._lock = threading.Lock()

    # ---- settings -------------------------------------------------------
    def load(self) -> dict[str, Any]:
        if not self.path.exists():
            return deepcopy(DEFAULTS)
        try:
            data = json.loads(self.path.read_text("utf-8"))
        except (OSError, json.JSONDecodeError):
            data = {}
        return _deep_merge(DEFAULTS, data)

    def save(self, data: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            merged = _deep_merge(self.load(), data)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(merged, indent=2), "utf-8")
            tmp.replace(self.path)
            return merged

    # ---- secrets --------------------------------------------------------
    def _keyring(self):
        if os.environ.get("PAGODA_DISABLE_KEYRING"):
            return None
        try:
            import keyring
            from keyring.backends import fail

            if isinstance(keyring.get_keyring(), fail.Keyring):
                return None
            return keyring
        except Exception:  # noqa: BLE001 - any backend problem means "no keychain"
            return None

    def _file_secrets(self) -> dict[str, str]:
        if not self._secrets_path.exists():
            return {}
        try:
            return json.loads(self._secrets_path.read_text("utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def set_secret(self, name: str, value: str | None) -> None:
        kr = self._keyring()
        if kr is not None:
            if value:
                kr.set_password(KEYRING_SERVICE, name, value)
            else:
                try:
                    kr.delete_password(KEYRING_SERVICE, name)
                except Exception:  # noqa: BLE001 - already absent
                    pass
            return
        with self._lock:
            secrets = self._file_secrets()
            if value:
                secrets[name] = value
            else:
                secrets.pop(name, None)
            self._secrets_path.write_text(json.dumps(secrets), "utf-8")
            os.chmod(self._secrets_path, 0o600)

    def get_secret(self, name: str) -> str | None:
        kr = self._keyring()
        if kr is not None:
            return kr.get_password(KEYRING_SERVICE, name)
        return self._file_secrets().get(name)

    def secret_storage(self) -> str:
        return "keychain" if self._keyring() is not None else "file"
