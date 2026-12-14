// fib(n) for 0 <= n <= 90, exactly. fib(79) and up are larger than 2^53, where a JavaScript
// number stops being exact, so the arithmetic uses BigInt.
export function fib(n: number): bigint {
  let a = 0n;
  let b = 1n;
  for (let i = 0; i < n; i++) [a, b] = [b, a + b];
  return a;
}

const arg = process.argv[2];
if (arg === undefined || !/^\d+$/.test(arg) || Number(arg) > 90) {
  console.error("usage: fib <n>, where n is a whole number from 0 to 90");
  process.exit(1);
}
console.log(fib(Number(arg)).toString());
