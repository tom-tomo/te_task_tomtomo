"""Starts/stops a local Appium server per test process.

If a server is already listening on the requested port (started manually or by CI)
it is reused and left running; only servers started by this library are stopped.
"""
import shutil
import socket
import subprocess
import time
from pathlib import Path

from robot.api import logger
from robot.api.deco import keyword, library


@library(scope="GLOBAL", auto_keywords=False)
class AppiumServer:

    def __init__(self):
        self._process = None
        self._log_handle = None

    @staticmethod
    def _is_listening(host, port):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(1)
            return sock.connect_ex((host, int(port))) == 0

    @keyword("Start Appium Server")
    def start_appium_server(self, host, port, log_file, timeout=60):
        """Ensures an Appium server is reachable on ``host:port``."""
        if self._is_listening(host, port):
            logger.info(f"Reusing Appium server already running on {host}:{port}.")
            return

        executable = shutil.which("appium")
        if not executable:
            raise RuntimeError("'appium' was not found on PATH. Install it with: npm install -g appium")

        log_path = Path(str(log_file))
        log_path.parent.mkdir(parents=True, exist_ok=True)
        self._log_handle = open(log_path, "w", encoding="utf-8")
        self._process = subprocess.Popen(
            [executable, "--address", str(host), "--port", str(port), "--log-timestamp", "--local-timezone"],
            stdout=self._log_handle,
            stderr=subprocess.STDOUT,
        )

        deadline = time.time() + float(timeout)
        while time.time() < deadline:
            if self._process.poll() is not None:
                self._cleanup()
                raise RuntimeError(f"Appium server exited during start-up. See {log_path}")
            if self._is_listening(host, port):
                logger.info(f"Appium server started on {host}:{port} (log: {log_path}).")
                return
            time.sleep(0.5)

        self.stop_appium_server()
        raise RuntimeError(f"Appium server did not start on {host}:{port} within {timeout}s. See {log_path}")

    @keyword("Stop Appium Server")
    def stop_appium_server(self):
        """Stops the server started by this process (no-op for reused servers)."""
        if self._process is None:
            return
        self._process.terminate()
        try:
            self._process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            self._process.kill()
        self._cleanup()

    def _cleanup(self):
        self._process = None
        if self._log_handle:
            self._log_handle.close()
            self._log_handle = None
