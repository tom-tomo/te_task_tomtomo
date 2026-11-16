"""Builds Selenium browser options so suites stay browser-agnostic."""
from robot.api.deco import keyword, library
from selenium import webdriver

_TRUE_VALUES = {"1", "true", "yes", "on"}


@library(scope="GLOBAL", auto_keywords=False)
class BrowserOptions:

    @keyword("Get Browser Options")
    def get_browser_options(self, browser, headless="false"):
        """Returns a configured Selenium ``Options`` object for chrome, edge or firefox.

        Returns ``None`` for browsers that need no tuning (e.g. safari).
        """
        name = str(browser).strip().lower()
        is_headless = str(headless).strip().lower() in _TRUE_VALUES

        if name in ("chrome", "googlechrome", "gc", "edge", "msedge"):
            options = webdriver.EdgeOptions() if "edge" in name else webdriver.ChromeOptions()
            if is_headless:
                options.add_argument("--headless=new")
            options.add_argument("--disable-notifications")
            options.add_argument("--no-first-run")
            options.add_argument("--no-default-browser-check")
            # CI containers: avoid sandbox / shared-memory crashes.
            options.add_argument("--no-sandbox")
            options.add_argument("--disable-dev-shm-usage")
            # The demo password is "leaked"; stop the password-manager popup from stealing focus.
            options.add_experimental_option(
                "prefs",
                {
                    "credentials_enable_service": False,
                    "profile.password_manager_enabled": False,
                    "profile.password_manager_leak_detection": False,
                },
            )
            return options

        if name in ("firefox", "ff"):
            options = webdriver.FirefoxOptions()
            if is_headless:
                options.add_argument("-headless")
            options.set_preference("signon.rememberSignons", False)
            return options

        return None
