#!/usr/bin/env bash
# Creates an isolated Python virtual environment (.venv) and installs dependencies.
set -e
cd "$(dirname "$0")"

PYTHON_BIN="${PYTHON_BIN:-python3}"
"$PYTHON_BIN" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' \
  || { echo "Python 3.10+ is required (found: $("$PYTHON_BIN" --version 2>&1))"; exit 1; }

[ -d .android_test_saos_venv ] || "$PYTHON_BIN" -m venv .android_test_saos_venv
# shellcheck disable=SC1091
source .android_test_saos_venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

[ -f .env ] || { [ -f .env.example ] && cp .env.example .env && echo "Created .env from .env.example - fill in your values."; }
echo
echo "Environment ready. Activate it with: source .android_test_saos_venv/bin/activate"
