#!/usr/bin/env python3
"""
fib(n) for 0 <= n <= 90, exactly. Python ints are arbitrary precision,
so no special handling is needed for large numbers.
"""
import sys

def fib(n: int) -> int:
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

def main():
    if len(sys.argv) != 2:
        sys.stderr.write("usage: fib <n>, where n is a whole number from 0 to 90\n")
        sys.exit(1)
    
    arg = sys.argv[1]
    # Check if it's ASCII digits only (no Unicode digits, no signs, no spaces, no decimals)
    if not arg.isascii() or not arg.isdecimal():
        sys.stderr.write("usage: fib <n>, where n is a whole number from 0 to 90\n")
        sys.exit(1)
    
    n = int(arg)
    if n < 0 or n > 90:
        sys.stderr.write("usage: fib <n>, where n is a whole number from 0 to 90\n")
        sys.exit(1)
    
    print(fib(n))

if __name__ == "__main__":
    main()