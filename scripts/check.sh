#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
python scripts/pre_push.py --skip-corpus --cached --parallel-build
