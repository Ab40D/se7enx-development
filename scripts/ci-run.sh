#!/usr/bin/env bash
# Runs a command; if it fails, repeats the end of its output as a GitHub error annotation.
set -o pipefail
log=$(mktemp)
"$@" 2>&1 | tee "$log"
code=$?
if [ "$code" -ne 0 ]; then
  msg=$(grep -v '^\s*$' "$log" | tail -n 30 | cut -c1-200 | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')
  echo "::error title=$1 failed::$msg"
fi
exit "$code"
