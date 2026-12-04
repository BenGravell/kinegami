#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ruff check src scripts tests
black --check src scripts tests
python -m unittest discover -s tests
python scripts/web_npm.py run check
python scripts/web_npm.py run build
