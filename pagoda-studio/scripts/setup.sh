#!/usr/bin/env bash
# One-time setup on macOS/Linux: backend virtualenv + frontend packages.
# Needs: Python 3.10+, Node 20+, Rust (https://rustup.rs). macOS also needs Xcode Command Line Tools.
set -euo pipefail
cd "$(dirname "$0")/.."
"${PYTHON:-python3}" -m venv backend/.venv   # override: PYTHON=python3.13 ./scripts/setup.sh
backend/.venv/bin/pip install -q --upgrade pip
backend/.venv/bin/pip install -q -r backend/requirements.txt
npm install
echo "Done. Start the app with: npm run app:dev"
