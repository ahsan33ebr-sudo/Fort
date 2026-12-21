#!/usr/bin/env bash
# اجرا روی کامپیوتر (لینوکس / مک). روی ویندوز از run.bat استفاده کنید.
set -euo pipefail
cd "$(dirname "$0")"
PY=$(command -v python3 || command -v python || true)
if [ -z "$PY" ]; then
  echo "Python 3 پیدا نشد. نصبش کنید: apt install python3   یا   brew install python3"
  exit 1
fi
exec "$PY" bridge.py "$@"
