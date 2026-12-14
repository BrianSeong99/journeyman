// Prints fib(n) for a whole number n from 0 to 90, as described in ../README.md.
// Standard library only; compiled with rustc by run.sh.

use std::process;

fn fail() -> ! {
    eprintln!("usage: run.sh <n>, where n is a whole number from 0 to 90");
    process::exit(1);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 2 || args[1].is_empty() {
        fail();
    }
    let arg = &args[1];
    // Digits only: rejects signs, decimals, exponents and anything non-ASCII.
    if !arg.bytes().all(|c| c.is_ascii_digit()) {
        fail();
    }
    let n: u64 = match arg.parse() {
        Ok(n) if n <= 90 => n,
        _ => fail(),
    };
    let (mut a, mut b): (u64, u64) = (0, 1);
    for _ in 0..n {
        let next = a + b;
        a = b;
        b = next;
    }
    println!("{}", a);
}
