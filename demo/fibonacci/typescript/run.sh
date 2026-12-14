#!/usr/bin/env bash
# Runs the TypeScript version: with tsx if the repository's packages are installed,
# otherwise with Node's built-in TypeScript support (Node 22.6 or later).
set -euo pipefail
dir="$(cd "$(dirname "$0")" && pwd)"
tsx="$dir/../../../node_modules/.bin/tsx"
if [ -x "$tsx" ]; then exec "$tsx" "$dir/fib.ts" "$@"; fi
exec node --experimental-strip-types --no-warnings "$dir/fib.ts" "$@"
