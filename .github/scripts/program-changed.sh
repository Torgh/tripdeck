#!/bin/sh
# Prints "true" when the program itself changed between two commits, "false" when only documents, tests
# or the repository's own tooling did. Without a commit to compare with (no earlier APK) it prints "true".
# Needs the whole history. Usage: program-changed.sh <base> <head>
base=$1
head=$2
[ -n "$base" ] || { echo true; exit 0; }
files=$(git diff --name-only --no-renames "$base" "$head" -- . \
  ':(exclude)*.md' ':(exclude)LICENSE' ':(exclude)docs' \
  ':(exclude)*.test.ts' ':(exclude)*.test.tsx' ':(exclude)test' ':(exclude)e2e' \
  ':(exclude)playwright.config.ts' ':(exclude)vitest.config.mts' ':(exclude)eslint.config.mjs' \
  ':(exclude).github' ':(exclude).githooks' ':(exclude).gitignore' ':(exclude).gitattributes') || exit 1
if [ -n "$files" ]; then echo true; else echo false; fi
