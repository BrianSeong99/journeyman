# Fibonacci in every language

A small project for demonstrating Journeyman. The spec is fixed and tiny, so every new language is a task a stranger or an agent can finish without asking anything, and a machine can tell when it's done.

| Language | Folder | Status |
| --- | --- | --- |
| TypeScript | [typescript/](typescript/) | Done |
| Python | `python/` | Open for a contributor |
| Rust | `rust/` | Open for a contributor |
| Go | `go/` | Open for a contributor |
| Ruby | `ruby/` | Open for a contributor |
| Java | `java/` | Open for a contributor |

## The spec

Each language lives in its own folder with a `run.sh` that takes one argument, `n`.

- If `n` is a whole number from 0 to 90 (digits only), print `fib(n)` in decimal on one line and exit 0. `fib(0)` is 0 and `fib(1)` is 1.
- Otherwise, including no argument, print a one-line message to stderr, nothing to stdout, and exit 1.
- The result must be exact. `fib(90)` is 2880067194370816120, which needs 64-bit integers. A floating-point number gets `fib(79)` and up wrong.
- Use only the language's standard library and the compiler or interpreter that ships with it. `run.sh` may compile first.

## Check it

```bash
node demo/fibonacci/check.mjs            # every language folder with a run.sh
node demo/fibonacci/check.mjs python     # one language
```

The cases are in [cases.json](cases.json): ten values including the ones around 2^53, six invalid inputs, and no argument. CI runs the same check on every pull request that touches this folder, with the checker and cases taken from the base branch.

## Issues to post from the studio

Paste one of these into the studio's chat after the repository link. The first line becomes the title.

```text
Add a Python version of the Fibonacci demo
Add demo/fibonacci/python/ with fib.py and run.sh, following the spec in demo/fibonacci/README.md.
Done when: `node demo/fibonacci/check.mjs python` passes.
Files in scope: demo/fibonacci/python/ only. Don't change cases.json, check.mjs or other languages.
```

```text
Add a Rust version of the Fibonacci demo
Add demo/fibonacci/rust/ with fib.rs and run.sh, following the spec in demo/fibonacci/README.md. Compile with rustc only, no Cargo and no crates; run.sh compiles into a temporary folder and runs the binary. u64 is enough up to 90.
Done when: `node demo/fibonacci/check.mjs rust` passes.
Files in scope: demo/fibonacci/rust/ only. Don't change cases.json, check.mjs or other languages.
```

```text
Add a Go version of the Fibonacci demo
Add demo/fibonacci/go/ with fib.go and run.sh, following the spec in demo/fibonacci/README.md. Standard library only; run.sh uses `go run`.
Done when: `node demo/fibonacci/check.mjs go` passes.
Files in scope: demo/fibonacci/go/ only. Don't change cases.json, check.mjs or other languages.
```

When one is merged, update its row in the table above.
