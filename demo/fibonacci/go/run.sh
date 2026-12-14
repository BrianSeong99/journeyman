#!/usr/bin/env bash
# Runs the Go version with `go run`, which compiles the single file and runs it.
set -euo pipefail
dir="$(cd "$(dirname "$0")" && pwd)"
exec go run "$dir/fib.go" "$@"
