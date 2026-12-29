#!/usr/bin/env bash
# Claude Code runs this whenever Claude tries to finish. If files changed and the tests
# fail, exit code 2 sends Claude back to work with the errors. No changes, no wait.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[ -z "$(git status --porcelain)" ] && exit 0
# The model tests need the Python packages in requirements.txt. Without them, run what we can.
py="python3 -m unittest discover tests"
python3 -c "import numpy, pandas, sklearn, xgboost" 2>/dev/null || py="python3 -m unittest tests/test_septa_log.py"
if ! out=$({ $py && node --test elevator-watch/tests/*.test.js; } 2>&1); then
  echo "Tests are failing. Fix them before you finish:" >&2
  echo "$out" | grep -vE "^(ok|# Subtest)" | tail -60 >&2
  exit 2
fi
