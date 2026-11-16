"""SauceDemo accounts. The password is read from the environment (SAUCE_PASSWORD)
so no credential has to be edited in the repository."""
import os

_PASSWORD = os.getenv("SAUCE_PASSWORD", "secret_sauce")

USERS = {
    "standard": {"username": "standard_user", "password": _PASSWORD},
    "locked_out": {"username": "locked_out_user", "password": _PASSWORD},
    "problem": {"username": "problem_user", "password": _PASSWORD},
    "performance_glitch": {"username": "performance_glitch_user", "password": _PASSWORD},
    "invalid_password": {"username": "standard_user", "password": "wrong_password"},
    "empty_username": {"username": "", "password": _PASSWORD},
    "empty_password": {"username": "standard_user", "password": ""},
}
