#!/usr/bin/env python3
"""Print fib(n) for a whole number n from 0 to 90, per ../README.md."""
import sys


def fail():
    print("usage: run.sh <n>, where n is a whole number from 0 to 90", file=sys.stderr)
    sys.exit(1)


def main():
    if len(sys.argv) != 2:
        fail()
    arg = sys.argv[1]
    if not arg or not all("0" <= c <= "9" for c in arg):
        fail()
    digits = arg.lstrip("0") or "0"
    if len(digits) > 2:
        fail()
    n = int(digits)
    if n > 90:
        fail()
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    print(a)


if __name__ == "__main__":
    main()
