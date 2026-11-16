"""Runtime configuration for the SauceDemo web suite.

Resolution order: process environment -> .env file -> default.
Robot command-line variables (--variable BROWSER:firefox) still win over these.
"""
import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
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
        "BASE_URL": os.getenv("BASE_URL", "https://www.saucedemo.com").rstrip("/"),
        "BROWSER": os.getenv("BROWSER", "chrome"),
        "HEADLESS": os.getenv("HEADLESS", "false"),
        "REMOTE_URL": os.getenv("REMOTE_URL", ""),
        "EXPLICIT_WAIT": os.getenv("EXPLICIT_WAIT", "10s"),
        "WINDOW_WIDTH": int(os.getenv("WINDOW_WIDTH", "1920")),
        "WINDOW_HEIGHT": int(os.getenv("WINDOW_HEIGHT", "1080")),
    }
