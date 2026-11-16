"""Robot Framework keyword library for JSON Schema (Draft 7) contract validation."""
import json
from pathlib import Path

from jsonschema import Draft7Validator
from robot.api import logger
from robot.api.deco import keyword, library


@library(scope="GLOBAL", auto_keywords=False)
class JsonSchemaLibrary:

    @keyword("Validate Json Schema")
    def validate_json_schema(self, instance, schema_path):
        """Fails with every violation listed when ``instance`` breaks the schema file."""
        schema_file = Path(str(schema_path)).resolve()
        if not schema_file.is_file():
            raise FileNotFoundError(f"Schema file not found: {schema_file}")
        schema = json.loads(schema_file.read_text(encoding="utf-8"))

        errors = sorted(Draft7Validator(schema).iter_errors(instance), key=lambda e: list(e.path))
        if errors:
            details = "\n".join(
                f"  - {'/'.join(map(str, error.path)) or '<root>'}: {error.message}" for error in errors
            )
            raise AssertionError(f"Response violates schema '{schema_file.name}':\n{details}")
        logger.info(f"Response matches schema '{schema_file.name}'.")
