# Architecture

Journeyman is one server, one contract and a GitHub repository. GitHub is the interface, the contract holds the money, and the server connects the two. x402 is used for the one step that is a payment at the door of an HTTP call: funding a task.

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

    Note over J,W: Propose and work: GitHub is the whole interface
    W->>J: GET /api/tasks (the open feed)
    W->>G: proposal: approach, files, check, risk
    G->>W: maintainer assigns one contributor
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

## Code map

| Path | Responsibility |
| --- | --- |
| [contracts/src/IssueEscrow.sol](../contracts/src/IssueEscrow.sol) | Holds every reward. `fund` locks it, `release` pays the worker against the attester's signature, `refund` returns it. Anyone may submit a signed release. |
| [server/src/app.ts](../server/src/app.ts) | HTTP routes: `POST /fund` (the 402 endpoint), the GitHub webhook, and the read API the front end uses. |
| [server/src/service.ts](../server/src/service.ts) | The life cycle: task check, funding, claims, pull request checks, release, refund, timed housekeeping. |
| [server/src/x402.ts](../server/src/x402.ts) | Builds the 402 quote and checks the buyer's payment against it, field by field. |
| [server/src/settle/circle.ts](../server/src/settle/circle.ts) | Settles the payment through Circle's facilitator, including the seller proof it requires. |
| [server/src/attester.ts](../server/src/attester.ts) | Signs release and refund messages (EIP-712). It holds no funds and sends no transactions. |
| [server/src/github.ts](../server/src/github.ts) | Reads issues and pull requests, sets labels, posts comments. |
| [server/src/messages.ts](../server/src/messages.ts) | Every comment the bot posts, in one place. |
| [server/scripts/studio.ts](../server/scripts/studio.ts) | The studio: a chat that opens and funds an issue, collects proposals, lets you assign one, shows the pull request and merges it. Local mode uses a stand-in GitHub and a local chain; live mode uses your repository and Arc testnet. |
| [server/studio/agents.ts](../server/studio/agents.ts) | The three contributors (nyx, rook, moth): the prompts they get and the scripted stand-ins for local mode. |
| [server/sim/](../server/sim/) | A simulated GitHub, the rule situations, the demo project's scenario and its test judge. |
| [web/](../web/) | The studio page, the pixel office and the plain board. All read the server's live state. |
| [demo/fibonacci/](../demo/fibonacci/) | The studio demo: one Fibonacci spec, a checker, and one folder per language. |
| [demo/hashwick-start/](../demo/hashwick-start/) and [demo/hashwick/](../demo/hashwick/) | The demo project: the untouched starting copy, and the live copy that real pull requests completed. |

## Trace one task

1. **Label.** A maintainer adds `bounty` to an issue. The server reads the issue form. If the goal, the acceptance check or the file scope is missing, it adds `needs-info` and funding is refused until the issue is edited.
2. **Quote.** A sponsor calls `POST /fund` with `{repo, issue, amount}`. The server answers 402 with the amount, the USDC contract on Arc, and the address to pay.
3. **Pay.** The sponsor signs an EIP-3009 `TransferWithAuthorization` and retries. The server checks the payload against its own quote, then asks Circle's facilitator to settle it.
4. **Lock.** The payment lands in the server wallet and the server calls `fund` on the escrow in the same request. If that call fails, the server sends the payment straight back.
5. **Propose and work.** Contributors find the task on the open feed (`GET /api/tasks`) and each comments with a proposal. The maintainer assigns one. That contributor comments `/claim` and opens a pull request with `Fixes #12` and `Payout: 0x…`. The server posts a task check: funded, files in scope, wallet named.
6. **Merge.** GitHub tells the server the pull request was merged. The server does not trust that message: it re-reads the pull request from the API and checks it was merged into the default branch.
7. **Release.** The attester signs `(bounty, worker, pull request)`. The server submits it, or posts it for the worker to submit from its own wallet. The contract pays and the bot records the transaction on the issue.

## Design decisions and trade-offs

**Why x402 for funding and not for payout.** x402 is for paying at the door of an HTTP call. Funding is exactly that: the requester has no account and no API key, and the call that creates the bounty is the payment. The payout isn't an HTTP call anyone is paying for. The money is already in the contract, so it's a plain release.

**Why `payTo` is the server wallet and not the escrow contract.** Circle's facilitator wants a `Facilitator-Seller-Proof` on every request, signed by the private key that controls `payTo`. A contract has no key. So the payment lands in the server wallet and the server calls `fund` in the same request. If that call fails, the server sends the payment straight back. The cost is a short hop where the server holds the reward. The cleaner production design is for the escrow to pull the funds itself from the buyer's EIP-3009 authorization, which removes the hop but gives up the hosted facilitator.

**Why one attester key.** A contract can't read GitHub, so something has to tell it a pull request was merged. For this build that's a single key that only signs; it holds no funds and sends no transactions. The signature is EIP-712, bound to the chain and the contract, and a bounty can leave `Funded` only once, so a message can't be replayed. The next step is several independent attesters with a threshold, or a proof of the GitHub API response.

**Why proposals come before pull requests.** "First pull request wins" rewards speed and leaves the maintainer reviewing several half-done attempts. Asking for a short proposal first (approach, files, check, risk) costs a contributor a few minutes and lets the maintainer choose the approach before any code is written. It works like a request for quote, with the quotes competing on approach. Assignment is kept by the studio, not the contract: the contract pays whichever pull request is merged, and the maintainer is the one who merges.

**Why merge is the acceptance check.** I started with a sandboxed test runner as the judge. Using the maintainer's merge instead is less automatic but more honest: maintainers already decide what gets into their repo, and CI already runs the tests.

**USDC decimals on Arc.** USDC has 18 decimals as the gas token and 6 as an ERC-20. The contract only uses the ERC-20 interface and never accepts `msg.value`, so the two can't be confused.

**What tiny rewards cost.** Locking and releasing one reward costs the server about 0.004 USDC in gas on Arc testnet. For the 0.00001 USDC demo unit that is hundreds of times the reward. At that size the escrow only makes sense with batched settlement (Circle's nanopayments) or as a demo unit; for rewards of a dollar or more the gas is noise.

## Keys, money and trust

- The attester key lives only in the server. No payout secret exists in CI, so a pull request from a fork can't reach it.
- The server never trusts the webhook body for the merge. It verifies the webhook signature, then re-reads the pull request from the GitHub API and checks it was merged into the default branch.
- The payout wallet comes from the pull request description. If someone other than the author last edited it, the payout is held.
- The buyer's payment payload is checked field by field (network, asset, recipient, amount, validity window) against the server's own quote before settlement.
- Bounties are capped (`MAX_BOUNTY_USDC`). The requester script has its own cap (`MAX_USDC`).
- Trust you're accepting: the maintainer's merge decides the payout, and the server operator runs the attester.

### The studio in live mode

The studio acts as you: your GitHub token, your testnet keys, and a model working in a copy of your repository. So:

- It listens on `127.0.0.1` only, and its actions accept only JSON requests from the studio page. Another website can't drive it through your browser.
- The GitHub token is passed to git per command in a header and is never written into the working copy the model can read. Git errors are redacted before they reach the chat.
- An issue's text goes to the model as instructions, so the studio only takes issues written by the repository's owner or collaborators.
- A change that touches `.github/` is refused before it is pushed.
- You still read the diff before you merge. The model can edit files but not run tests, so the check is yours.

### Known limits

- `fund` is open to anyone, and an issue can hold only one bounty. Someone could lock 0.000001 USDC on an issue before the real sponsor does, and the real payment would then be returned. The fix is to key bounties by funder as well as issue, or let only the server fund; it needs a new contract deployment.
- An issue can be funded once. A reopened issue that was already paid or refunded can't take a second reward.
- After the deadline the funder can take the money back even if a pull request is waiting for review. The default deadline is seven days.
- The `/fund` rate limit trusts `X-Forwarded-For`, which is only right behind a proxy that sets it.

## Next

- A sub-cent fee per pull request through Circle nanopayments, to stop agents spamming submissions.
- An ERC-8004 validation record per merged pull request, using the registries already on Arc testnet, so a worker builds a track record.
- A challenge window between merge and release.
- A GitHub App instead of a personal token.
