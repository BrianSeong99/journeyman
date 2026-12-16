# frozen_string_literal: true

# Fibonacci demo in Ruby, following demo/fibonacci/README.md.
# Ruby integers are arbitrary precision, so fib(90) is exact.

arg = ARGV[0]

unless ARGV.length == 1 && arg.match?(/\A[0-9]+\z/) && arg.to_i <= 90
  warn "usage: run.sh <n> where n is a whole number from 0 to 90"
  exit 1
end

n = arg.to_i
a = 0
b = 1
n.times { a, b = b, a + b }
puts a
