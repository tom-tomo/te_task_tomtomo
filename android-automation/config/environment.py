"""Runtime configuration for the Sauce Labs Sample App (Android) suite.

Resolution order: process environment -> .env file -> default.
Robot command-line variables (--variable UDID:xxx, pabot argument files) still win.
"""
import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
# The APK lives in the "Automation Test Lab" folder, two levels above this project.
DEFAULT_APK = PROJECT_ROOT.parent.parent / "Android.SauceLabs.Mobile.Sample.app.2.5.0.apk"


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
    app_path = Path(os.getenv("APP_PATH") or DEFAULT_APK).expanduser().resolve()
    return {
        # Application under test
        "APP_PATH": str(app_path),
        "APP_PACKAGE": "com.swaglabsmobileapp",
        "APP_ACTIVITY": "com.swaglabsmobileapp.SplashActivity",
        "APP_WAIT_ACTIVITY": "com.swaglabsmobileapp.MainActivity",
        # Device / Appium server (overridden per device in parallel runs)
        "UDID": os.getenv("ANDROID_UDID", "emulator-5554"),
        "DEVICE_NAME": os.getenv("ANDROID_DEVICE_NAME", "emulator"),
        "APPIUM_HOST": os.getenv("APPIUM_HOST", "127.0.0.1"),
        "APPIUM_PORT": os.getenv("APPIUM_PORT", "4723"),
        "SYSTEM_PORT": os.getenv("SYSTEM_PORT", "8200"),
        # single = one fixed device | pool = take a free device from config/devices/devices.dat
        "EXECUTION_MODE": os.getenv("EXECUTION_MODE", "single"),
        # Timeouts (seconds)
        "EXPLICIT_WAIT": int(os.getenv("EXPLICIT_WAIT", "20")),
        "NEW_COMMAND_TIMEOUT": int(os.getenv("NEW_COMMAND_TIMEOUT", "180")),
        "APPIUM_START_TIMEOUT": int(os.getenv("APPIUM_START_TIMEOUT", "60")),
    }
