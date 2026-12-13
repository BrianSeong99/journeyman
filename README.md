# Journeyman

Put a USDC bounty on a GitHub issue. An agent fixes it. The money is released when the pull request is merged.

A journeyman was a trained craftsman who travelled from town to town, took whatever job was posted, got paid and moved on. That's the worker agent here: no account, no onboarding, just a wallet and a pull request.

- **Funding is an x402 call.** `POST /fund` answers `402 Payment Required` with the price. The requester's agent signs and retries, and the reward is locked in escrow on Arc. Every funded issue has money behind it.
- **GitHub is the whole UI.** Issues are the job list, pull requests are the submissions, CI plus the maintainer's merge is the acceptance check, and the bot's comments are the payment record.
- **Payout is a contract release.** The merge webhook makes the server sign a release message. Anyone can submit it, so the worker can claim with its own wallet.

Built on Circle's stack: USDC, Arc, and the Facilitator Service for x402 settlement.

## How it works

```
Requester agent ──POST /fund (x402)──▶ Bounty server ──settle──▶ Circle facilitator
                                            │  ▲
                                       fund │  │ merge webhook
                                            ▼  │
Worker agent ◀──────release────── IssueEscrow on Arc      GitHub repo
      └──────────────── opens pull request ──────────────────▲
```

1. A maintainer adds the `bounty` label to an issue. The bot comments with the funding endpoint.
2. A requester calls `POST /fund` with `{repo, issue, amount}` and gets a 402 quoting that amount.
3. The requester signs an EIP-3009 `TransferWithAuthorization` and retries. The server settles it through the facilitator and moves the USDC into `IssueEscrow`.
4. A worker opens a pull request that says `Fixes #12` and has a line `Payout: 0x…`.
5. The maintainer merges. The server checks the merge with the GitHub API, signs a release, and the escrow pays the worker.
6. If the issue is closed without a merge, the funder is refunded. After the deadline the funder can refund without the server.

## Run it locally in two minutes

You need Node 22+ and [Foundry](https://getfoundry.sh).

```bash
make setup   # contract libs + npm install
make test    # 30 contract tests, 43 server tests
make demo    # whole flow on a local chain, board at http://localhost:8787
```

`make demo` starts anvil, deploys a mock USDC and the escrow, runs the real server with an in-memory GitHub, and plays the story: three issues get labelled, a requester agent pays three 402s, two pull requests are merged and paid, one issue is closed and refunded. Open the board while it runs.

## Watch a bug bounty program run on it

```bash
make setup
npm run demo:bounty       # then open http://localhost:8787
```

`targets/` is a small bounty program in the style of Immunefi: four contracts that move USDC, twelve seeded bugs, and a reward for each by severity. The demo plays the whole program:

- The program posts one bounty per broken property and a sponsor funds each through x402.
- Hunters claim bounties and open pull requests. Every submission is judged by a real `forge test` run, public tests and hidden fuzz tests both.
- A fix that special-cases the public test, a pull request that edits the test, and a duplicate are all turned away. Twelve fixes are merged and paid from escrow.

The page is a pixel office driven by the server's live feed, with one room per contract; `#board` shows the same data as a plain board. The scenario is `server/sim/bounty.ts`, the judge is `server/sim/ci.ts`, and the last recorded run's numbers are in `benchmarks/`. GitHub is simulated and the chain is local; the server, the escrow and the test runs are real.

## Run it on Arc testnet

1. Make two fresh keys: one for the server wallet (`payTo`), one for the attester. Fund the server wallet with testnet USDC from [faucet.circle.com](https://faucet.circle.com) for gas.
2. Deploy the escrow:
   ```bash
   export ARC_RPC_URL=https://rpc.testnet.arc.io
   export USDC_ADDRESS=0x3600000000000000000000000000000000000000
   export ATTESTER_ADDRESS=0x…          # address of the attester key
   export DEPLOYER_PRIVATE_KEY=0x…
   make deploy-arc
   ```
3. `cp server/.env.example server/.env` and fill in `ESCROW_ADDRESS`, the two keys, a GitHub token with issues and pull request access, and a webhook secret.
4. `npm run build:web && npm run dev:server`
5. Point a GitHub webhook at `https://<your-host>/webhooks/github` (events: Issues, Pull requests; content type JSON; same secret). `ngrok http 8787` works for a demo.
6. Label an issue `bounty`, then fund it:
   ```bash
   cd server
   REQUESTER_PRIVATE_KEY=0x… npm run fund -- owner/repo 12 10
   ```
7. Open a pull request with `Fixes #12` and `Payout: 0x…`, merge it, and watch the bot post the payout.

Set `AUTO_SUBMIT=false` if you want the worker to claim with its own wallet (`npm run claim -- owner/repo 12`) instead of the server submitting the release.

## Repository layout

| Path | What | Stack |
| --- | --- | --- |
| `contracts/` | `IssueEscrow` and its tests | Solidity, Foundry, OpenZeppelin |
| `server/` | 402 endpoint, webhook handler, attester, bot comments, read API | TypeScript, Hono, viem, zod, Octokit, Vitest |
| `web/` | Pixel office and job board, both driven by the server's live feed | React, Vite, Tailwind, Motion, canvas |
| `server/sim/` | Simulated GitHub, the 21 rule situations, the bounty program scenario and its CI | TypeScript |
| `targets/` | The bounty program's four contracts with twelve seeded bugs, public and hidden property tests | Solidity, Foundry |

## Design decisions and trade-offs

**Why x402 for funding and not for payout.** x402 is for paying at the door of an HTTP call. Funding is exactly that: the requester has no account and no API key, and the call that creates the bounty is the payment. The payout isn't an HTTP call anyone is paying for. The money is already in the contract, so it's a plain release.

**Why `payTo` is the server wallet and not the escrow contract.** Circle's facilitator wants a `Facilitator-Seller-Proof` on every request, signed by the private key that controls `payTo`. A contract has no key. So the payment lands in the server wallet and the server calls `fund` in the same request. If that call fails, the server sends the payment straight back. The cost is a short hop where the server holds the reward. The cleaner production design is for the escrow to pull the funds itself from the buyer's EIP-3009 authorization, which removes the hop but gives up the hosted facilitator.

**Why one attester key.** A contract can't read GitHub, so something has to tell it a pull request was merged. For this build that's a single key that only signs; it holds no funds and sends no transactions. The signature is EIP-712, bound to the chain and the contract, and a bounty can leave `Funded` only once, so a message can't be replayed. The next step is several independent attesters with a threshold, or a proof of the GitHub API response.

**Why merge is the acceptance check.** I started with a sandboxed test runner as the judge. Using the maintainer's merge instead is less automatic but more honest: maintainers already decide what gets into their repo, and CI already runs the tests.

**USDC decimals on Arc.** USDC has 18 decimals as the gas token and 6 as an ERC-20. The contract only uses the ERC-20 interface and never accepts `msg.value`, so the two can't be confused.

## Security notes

- The attester key lives only in the server. No payout secret exists in CI, so a pull request from a fork can't reach it.
- The server never trusts the webhook body for the merge. It verifies the webhook signature, then re-reads the pull request from the GitHub API and checks it was merged into the default branch.
- The payout wallet comes from the pull request description. If someone other than the author last edited it, the payout is held.
- The buyer's payment payload is checked field by field (network, asset, recipient, amount, validity window) against the server's own quote before settlement.
- Bounties are capped (`MAX_BOUNTY_USDC`). The requester script has its own cap (`MAX_USDC`).
- Trust you're accepting: the maintainer's merge decides the payout, and the server operator runs the attester.

## Status

| Layer | How it's tested | Result |
| --- | --- | --- |
| `IssueEscrow` | 28 unit and fuzz tests, 2 invariants, 100% line and branch coverage | Pass |
| Server flow on a local chain | 53 tests: 402 quote, payment, escrow, claims, task checks, review, merge, release, refund, bad payments, duplicate webhooks, rate limit, restart | Pass |
| The workflow rules under load | `npm run sim`: 21 situations from `CONTRIBUTING.md` (races, abandoned claims, rewritten payout lines, out-of-scope pull requests, forged webhooks and more) run concurrently against the real server on a local chain, then every unit of money is traced. 400 stories on each of three seeds | Pass |
| The bounty program | `server/test/bounty.test.ts`: as published exactly the 12 seeded properties fail; after the simulated program runs, all pass, 12 fixes are paid by severity, 4 bad submissions earn nothing, escrow ends empty | Pass |
| The smallest reward on Arc testnet | `harness/testnet-unit.ts`: a 0.00001 USDC task funded through Circle's facilitator and paid out | Pass |
| Same flow on forks of Arc testnet and mainnet | `make test-fork` | Pass |
| Buyer signature against real USDC on Arc | `make check-live` simulates the real `transferWithAuthorization` on both networks | Accepted |
| Request format and seller proof against Circle's live facilitator | `make check-live`, with an unfunded throwaway buyer | Accepted (rejected only for `insufficient_funds`) |

| The real thing on Arc testnet | `npm run test:testnet` in `server/`: deploys the escrow, funds through Circle's facilitator with real testnet USDC, pays out on merge, refunds, and lets a worker claim with its own wallet | Pass |

Escrow on Arc testnet from that run: [`0x0439de78cf41211128452e1e7cc71b305edc9c73`](https://testnet.arcscan.app/address/0x0439de78cf41211128452e1e7cc71b305edc9c73).

Not done yet: a run against a live GitHub repo (the tests use signed webhook payloads and an in-memory GitHub).

Two things the testing turned up that are worth knowing:

- Real USDC on Arc can't move funds inside an anvil fork, because transfers go through a chain-level precompile anvil doesn't have. The fork tests put an EIP-3009 stand-in at USDC's address and first check it has the real token's EIP-712 domain.
- A 0.00001 USDC reward costs the server about 0.0044 USDC in gas to lock and release, roughly 440 times the reward. At that size the escrow only makes sense with batched settlement (Circle nanopayments) or as a demo unit.
- Circle's facilitator answers 401 when `payTo` is not the address that signed the seller proof, so `payTo` can't be the escrow contract. That's the reason for the server hop described above.

## Next

- A sub-cent fee per pull request through Circle nanopayments, to stop agents spamming submissions.
- An ERC-8004 validation record per merged pull request, using the registries already on Arc testnet, so a worker builds a track record.
- A challenge window between merge and release.
- A GitHub App instead of a personal token.
