#!/bin/sh
# Prints "true" when everything between two commits is documentation, "false" otherwise. In doubt
# (no commit to compare with, as on a schedule or a new branch) it prints "false": all checks run.
# Needs the whole history. Usage: docs-only.sh <base> <head>
base=$1
head=$2
# --no-renames: code moved into docs/ also counts as code that is gone.
if ! files=$(git diff --name-only --no-renames "$base...$head" 2>/dev/null) || [ -z "$files" ]; then
  echo false
elif printf '%s\n' "$files" | grep -qvE '^(docs/.*|[^/]+\.md|LICENSE|\.github/(ISSUE_TEMPLATE/.*|FUNDING\.yml|[^/]+\.md))$'; then
  echo false
else
  echo true
fi
