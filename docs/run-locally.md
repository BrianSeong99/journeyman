# Run it on your laptop

Everything runs locally: a local chain, the real server, a simulated GitHub. No keys and no accounts.

You need Node 22+ and [Foundry](https://getfoundry.sh).

```bash
make setup                # contract libraries and npm install
npm run demo:project      # then open http://localhost:8787
```

## What you are watching

[demo/hashwick-start](../demo/hashwick-start/) is a small fictional open-source library: hash-based (post-quantum) signatures in a few hundred lines of TypeScript. It is published with twelve open tasks of four kinds.

| Kind | Example task | How it is judged |
| --- | --- | --- |
| Bug | WOTS signatures can be forged by hashing the chains forward | A failing test turns green |
| Feature | Support w = 4 and w = 256 | New tests pass, including a hidden one for every option |
| Docs | The README quickstart does not run | The README's code blocks execute, its table matches the code, its links resolve |
| Example | A wallet that signs several payments | The example runs and returns a valid result |

The demo plays the project's whole board:

1. The maintainer posts the tasks and a sponsor funds each through x402.
2. Contributors claim tasks and open pull requests. Each submission is judged by a real run of the project's tests, public and hidden.
3. Four submissions are turned away: a fix that only passes the public test, half a feature, a pull request that edits the test, and a duplicate.
4. Twelve pull requests are merged and paid from escrow.

The page is a pixel office driven by the server's live feed. Add `#board` to the address for a plain board of the same data.

## What is real here

The server, the escrow contract, the funding call, the library and its test runs are real. GitHub is simulated, the chain is local, and the contributors are scripted from an answer key in [server/sim/tasks.json](../server/sim/tasks.json). No model is writing the code.

## Other things to run

| Command | What it does |
| --- | --- |
| `make test` | 30 contract tests and 55 server tests |
| `npm run sim` | 21 rule situations run at once against the real server, then every unit of money is traced |
| `make demo` | A shorter story: three issues, two paid, one refunded |
| `npm run sandbox` | The same system driven one command at a time from a second terminal (the commands are listed at the top of [server/scripts/sandbox.ts](../server/scripts/sandbox.ts)), to see each 402, comment and balance by hand |

The scenario is [server/sim/project.ts](../server/sim/project.ts) and the judge is [server/sim/ci.ts](../server/sim/ci.ts).
