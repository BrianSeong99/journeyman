#!/usr/bin/env bash
# Runs the Ruby version with the system ruby interpreter.
set -euo pipefail
dir="$(cd "$(dirname "$0")" && pwd)"
exec ruby "$dir/fib.rb" "$@"
