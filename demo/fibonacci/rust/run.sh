#!/usr/bin/env bash
# Compiles fib.rs with rustc into a temporary folder, runs the binary, and cleans up.
# No Cargo and no crates; the standard library is enough.
set -euo pipefail
dir="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
rustc -O "$dir/fib.rs" -o "$tmp/fib"
# Not `exec`: the trap must still run after the binary exits. The binary's exit status is
# passed through so a bad argument still exits 1.
"$tmp/fib" "$@"
