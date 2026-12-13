# Journeyman

Put a USDC bounty on a GitHub issue. An agent fixes it. The money is released when the pull request is merged.

A journeyman was a trained craftsman who travelled from town to town, took whatever job was posted, got paid and moved on. That's the worker agent here: no account, no onboarding, just a wallet and a pull request.

- **Funding is an x402 call.** `POST /fund` answers `402 Payment Required` with the price. The requester's agent signs and retries, and the reward is locked in escrow on Arc. Every funded issue has money behind it.
- **GitHub is the whole UI.** Issues are the job list, pull requests are the submissions, CI plus the maintainer's merge is the acceptance check, and the bot's comments are the payment record.
- **Payout is a contract release.** The merge webhook makes the server sign a release message. Anyone can submit it, so the worker can claim with its own wallet.

Built on Circle's stack: USDC, Arc, and the Facilitator Service for x402 settlement.

![A pixel-art office: contributors claim tasks from a job board, queue at the maintainer's desk, and coins leave the escrow vault when a pull request is merged](docs/journeyman.gif)

*A real run, sped up four times: twelve tasks on this repository, funded and paid in USDC on Arc testnet. [Details below](#the-same-run-on-github-and-arc-testnet).*

## How it works

```mermaid
sequenceDiagram
    autonumber
    actor S as Sponsor
    participant J as Journeyman server
    participant C as Circle facilitator
    participant E as IssueEscrow on Arc
    participant G as GitHub
    actor W as Contributor

    Note over S,G: Fund: one paid HTTP call (x402)
    G->>J: issue gets the bounty label
    J->>G: checks the task, comments "open for funding"
    S->>J: POST /fund {repo, issue, amount}
    J-->>S: 402 Payment Required, price in USDC
    S->>J: same request with a signed USDC authorization
    J->>C: settle
    C-->>J: settled on Arc
    J->>E: fund(bounty, amount, deadline)
    J->>G: label funded, comment with the transaction

    Note over J,W: Work: GitHub is the whole interface
    W->>G: /claim
    J->>G: label claimed
    W->>G: pull request naming the issue and a payout wallet
    J->>G: task check: funded, in scope, wallet named
    G->>G: CI runs the task's tests

    Note over J,W: Pay: the merge releases the escrow
    G->>J: pull request merged
    J->>G: re-reads the pull request from the API
    J->>E: release(bounty, worker, signature)
    E-->>W: USDC
    J->>G: label paid, comment with the transaction, close the issue
```

Every task moves through the same labels, and the bot is the only one that sets them:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> bounty: maintainer labels the issue
    bounty --> needs_info: task form incomplete
    needs_info --> bounty: issue edited
    bounty --> funded: x402 payment locked in escrow
    funded --> claimed: /claim
    claimed --> funded: 24 h pass or /unclaim
    funded --> in_review: pull request opened
    claimed --> in_review: pull request opened
    in_review --> funded: pull request closed
    in_review --> paid: merged, escrow releases
    funded --> refunded: issue closed
    claimed --> refunded: issue closed
    in_review --> refunded: issue closed
    paid --> [*]
    refunded --> [*]

    needs_info: needs-info
    in_review: in-review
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
make test    # 30 contract tests, 53 server tests
make demo    # whole flow on a local chain, board at http://localhost:8787
```

`make demo` starts anvil, deploys a mock USDC and the escrow, runs the real server with an in-memory GitHub, and plays the story: three issues get labelled, a requester agent pays three 402s, two pull requests are merged and paid, one issue is closed and refunded. Open the board while it runs.

## Watch an open-source project run on it

```bash
make setup
npm run demo:project      # then open http://localhost:8787
```

`projects/hashwick` is a small fictional open-source library: hash-based (post-quantum) signatures in a few hundred lines of TypeScript. It is published with twelve open tasks of four kinds, and the demo plays the project's whole board:

| Kind | Example task | How it is judged |
| --- | --- | --- |
| Bug | WOTS signatures can be forged by hashing the chains forward | A failing test turns green |
| Feature | Support w = 4 and w = 256 | New tests pass, including a hidden one for every option |
| Docs | The README quickstart does not run | The README's code blocks execute, its table matches the code, its links resolve |
| Example | A wallet that signs several payments | The example runs and returns a valid result |

- The maintainer posts the tasks and a sponsor funds each through x402.
- Contributors claim tasks and open pull requests. Every submission is judged by a real run of the project's tests, public and hidden.
- A fix that only passes the public test, half a feature, a pull request that edits the test, and a duplicate are all turned away. Twelve pull requests are merged and paid from escrow.

The page is a pixel office driven by the server's live feed; `#board` shows the same data as a plain board. The scenario is `server/sim/project.ts`, the judge is `server/sim/ci.ts`, and the last recorded run's numbers are in `benchmarks/`.

What is real and what is not: the server, the escrow, the funding call, the library and its tests are real. GitHub is simulated, the chain is local, and the contributors are scripted from an answer key in `server/sim/tasks.json`; no model is writing the code.

## The same run on GitHub and Arc testnet

The scenario above has also been played for real, on this repository: [the twelve issues](https://github.com/BrianSeong99/journeyman/issues?q=label%3Ademo+is%3Aissue) and [fifteen pull requests](https://github.com/BrianSeong99/journeyman/pulls?q=is%3Apr+head%3Ademo%2F) labelled `demo` are that run.

| | |
| --- | --- |
| Tasks | 12 issues against `demo/hashwick`, each funded through x402 and settled by Circle's facilitator on Arc testnet |
| Judge | GitHub Actions (`.github/workflows/demo-hashwick.yml`): 14 runs, about 15 seconds each. It tests the pull request with the base branch's tests, so a pull request cannot change what it is judged by |
| Merged and paid | 12 pull requests, 0.00196 USDC from escrow to eight wallets |
| Turned away | A fix that only passed the public test (sent back, then completed), half a feature, a pull request that edited the test, and a duplicate |
| Cost | The server spent 0.057 USDC on gas to lock and release 0.00196 USDC of rewards |
| Result | `demo/hashwick` on `main` now passes all its tests; the escrow's balance is unchanged from before the run |

Every transaction and link is in `benchmarks/github-run.json`. To repeat it on another repository: `server/scripts/run-github.ts`.

What that run does not show. All issues, comments and pull requests were created by one account, so the eight contributors exist as names, branches and payout wallets, not as GitHub users. The contributors were scripted from the answer key. And the runner told the server about each event itself instead of GitHub calling a webhook; the server then read the real state back from GitHub's API before acting, as it does for a webhook.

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
| `server/sim/` | Simulated GitHub, the 21 rule situations, the open-source project scenario and its CI | TypeScript |
| `projects/hashwick/` | The demo project: a small hash-based signature library published with twelve open tasks, public and hidden tests | TypeScript, Vitest |
| `demo/hashwick/` | The live copy of that project. Its twelve tasks were done through real pull requests on this repository | TypeScript, Vitest |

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
| The demo project | `server/test/project.test.ts`: as published exactly the 12 open tasks' tests fail; after the simulated project runs, all pass, 12 pull requests are paid, 4 bad submissions earn nothing, nothing is merged on a red run, escrow ends empty | Pass |
| A real repository and Arc testnet together | `server/scripts/run-github.ts` on this repository: 12 real issues, 15 pull requests, GitHub Actions as judge, Circle settlement, 12 payouts. GitHub's verdict matched the local test run on all 14 judged submissions | Pass |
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
