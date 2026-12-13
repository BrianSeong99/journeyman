# Testing

| Layer | How it's tested | Result |
| --- | --- | --- |
| `IssueEscrow` | 28 unit and fuzz tests, 2 invariants, 100% line and branch coverage | Pass |
| Server flow on a local chain | 55 tests: 402 quote, payment, escrow, claims, task checks, review, merge, release, refund, bad payments, duplicate webhooks, rate limit, restart | Pass |
| The workflow rules under load | `npm run sim`: 21 situations from `CONTRIBUTING.md` (races, abandoned claims, rewritten payout lines, out-of-scope pull requests, forged webhooks and more) run concurrently against the real server on a local chain, then every unit of money is traced. 400 stories on each of three seeds | Pass |
| The demo project | `server/test/project.test.ts`: as published exactly the 12 open tasks' tests fail; after the simulated project runs, all pass, 12 pull requests are paid, 4 bad submissions earn nothing, nothing is merged on a red run, escrow ends empty | Pass |
| A real repository and Arc testnet together | `server/scripts/run-github.ts` on this repository: 12 real issues, 15 pull requests, GitHub Actions as judge, Circle settlement, 12 payouts. GitHub's verdict matched the local test run on all 14 judged submissions | Pass |
| The smallest reward on Arc testnet | `harness/testnet-unit.ts`: a 0.00001 USDC task funded through Circle's facilitator and paid out | Pass |
| Same flow on forks of Arc testnet and mainnet | `make test-fork` | Pass |
| Buyer signature against real USDC on Arc | `make check-live` simulates the real `transferWithAuthorization` on both networks | Accepted |
| Request format and seller proof against Circle's live facilitator | `make check-live`, with an unfunded throwaway buyer | Accepted (rejected only for `insufficient_funds`) |
| The real thing on Arc testnet | `npm run test:testnet` in `server/`: deploys the escrow, funds through Circle's facilitator with real testnet USDC, pays out on merge, refunds, and lets a worker claim with its own wallet | Pass |

Escrow on Arc testnet from that run: [`0x0439de78cf41211128452e1e7cc71b305edc9c73`](https://testnet.arcscan.app/address/0x0439de78cf41211128452e1e7cc71b305edc9c73).

Not exercised yet: GitHub calling the server's webhook over the internet. The tests use signed webhook payloads, and the live run delivered events from the runner.

## What the testing turned up

- Real USDC on Arc can't move funds inside an anvil fork, because transfers go through a chain-level precompile anvil doesn't have. The fork tests put an EIP-3009 stand-in at USDC's address and first check it has the real token's EIP-712 domain.
- A 0.00001 USDC reward costs the server about 0.0044 USDC in gas to lock and release, roughly 440 times the reward. At that size the escrow only makes sense with batched settlement (Circle nanopayments) or as a demo unit.
- Circle's facilitator answers 401 when `payTo` is not the address that signed the seller proof, so `payTo` can't be the escrow contract. That's the reason for the server hop described above.

## Run the checks yourself

| Command | Needs | Checks |
| --- | --- | --- |
| `make test` | Foundry | Contract and server tests on a local chain |
| `npm run sim` | Foundry | The rule situations under load. `SEED=7 STORIES=400 npm run sim` for a bigger run |
| `make test-fork` | Network | The flow on forks of Arc testnet and mainnet |
| `make check-live` | Network | The buyer's signature against real USDC, and the request format against Circle's facilitator |
| `npm run test:testnet` in `server/` | Funded testnet keys | Deploy, fund through Circle, pay out, refund |

Numbers from recorded runs are in [benchmarks/](../benchmarks/).
