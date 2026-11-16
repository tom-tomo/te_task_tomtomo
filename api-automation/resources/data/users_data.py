"""Test data for the /users endpoints. Kept apart from test logic on purpose."""

# Fixture users that ReqRes always serves.
EXISTING_USER_ID = 2
NON_EXISTENT_USER_ID = 23
OUT_OF_RANGE_PAGE = 999

# Request payloads (shape taken from the assessment brief: {"name": "...", "job": "..."}).
NEW_USER = {"name": "morpheus", "job": "leader"}
UPDATED_USER = {"name": "morpheus", "job": "zion resident"}
PARTIAL_UPDATE = {"job": "automation architect"}
