"""Runtime configuration for the ReqRes API test suite.

Values are resolved in this order: process environment -> .env file -> default.
Secrets (the API key) are never stored in the repository.
"""
import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    """Load KEY=VALUE pairs from a .env file without overriding real env vars."""
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip("'\""))


def get_variables() -> dict:
    _load_dotenv(PROJECT_ROOT / ".env")
    return {
        "BASE_URL": os.getenv("REQRES_BASE_URL", "https://reqres.in/api").rstrip("/"),
        "API_KEY": os.getenv("REQRES_API_KEY", ""),
        "REQUEST_TIMEOUT": float(os.getenv("REQUEST_TIMEOUT_SECONDS", "15")),
        "MAX_RESPONSE_TIME": float(os.getenv("MAX_RESPONSE_TIME_SECONDS", "5")),
    }
