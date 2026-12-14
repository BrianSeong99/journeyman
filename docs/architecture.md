# Architecture

Journeyman is one server, one contract and a GitHub repository. GitHub is the interface, the contract holds the money, and the server connects the two. x402 is used for the one step that is a payment at the door of an HTTP call: funding a task.

```mermaid
sequenceDiagram
    actor S as Sponsor
    participant J as Journeyman server
    participant C as Circle facilitator
    participant E as IssueEscrow on Arc
    participant G as GitHub
    actor W as Contributor

    S->>J: POST /fund {repo, issue, amount}
    J-->>S: 402 Payment Required, price in USDC
    S->>J: same request, signed USDC authorization
    J->>C: settle
    J->>E: fund(bounty, sponsor, amount, deadline)
    W->>G: proposal, then /claim once assigned
    W->>G: pull request with Fixes #N and Payout: 0x…
    G->>J: merged
    J->>G: re-read the pull request from the API
    J->>E: release(bounty, wallet, pull request, attester signature)
    E-->>W: USDC
```

For where each part lives in the code, see [AGENTS.md](../AGENTS.md#where-things-are).

## How a task moves

1. **Label.** A maintainer adds `bounty` to an issue. If the task form is missing the goal, the "Done when" check or the file scope, the bot adds `needs-info` and funding is refused until the issue is edited.
2. **Quote.** A sponsor calls `POST /fund` with `{repo, issue, amount}`. The server answers 402 with the amount, USDC on Arc, and the address to pay.
3. **Pay.** The sponsor signs an EIP-3009 `TransferWithAuthorization` and retries. The server checks the payload against its own quote field by field, then asks Circle's facilitator to settle it.
4. **Lock.** The payment lands in the server wallet, and in the same request the server calls `fund` on the escrow, recording the sponsor as the funder. If that call fails, the server sends the payment straight back.
5. **Propose and work.** Contributors find the task on the open feed (`GET /api/tasks`) and each comments with a proposal. The maintainer assigns one, who comments `/claim` and opens a pull request with `Fixes #N` and `Payout: 0x…`. The bot posts a task check: funded, files in scope, wallet named.
6. **Merge.** The server doesn't trust the merge event: it re-reads the pull request from the API and checks it was merged into the default branch.
7. **Release.** The attester signs `(bounty, wallet, pull request)`. The server submits it, or posts it for the contributor to submit from their own wallet. The contract pays and the bot records the transaction on the issue.

An issue carries one label at a time, and only the bot moves it after `bounty`:

| Label | Meaning |
| --- | --- |
| `bounty` | A task that can be funded. Set by the maintainer. |
| `needs-info` | The task form is incomplete; funding is refused |
| `funded` | The reward is locked in escrow |
| `claimed` | A contributor holds it, for 24 hours. A claim is a courtesy: the reward goes to the pull request that is merged. |
| `in-review` | A pull request is open |
| `paid` | Merged and paid |
| `refunded` | Closed without a merge; the sponsor got the money back |

The bot keeps one comment per subject and edits it in place. Each ends with a hidden marker such as `<!-- journeyman:funded -->` so agents can find it.

## When things go wrong

| Situation | What happens |
| --- | --- |
| Two pull requests for one task | The first one merged is paid; the other is told the reward is gone |
| Merged with no `Payout:` line | The reward waits in escrow until the author adds the line |
| Someone other than the author edits the description | The payout is held until the author re-saves it |
| A pull request changes files the task didn't list | The task check names them before review |
| Issue closed as "not planned" | Refunded at once |
| Issue closed as "completed" with nothing merged | Refunded after a short grace period, in case a merge event is still on its way |
| Merged into a branch other than the default | Not paid |
| The same webhook delivered twice | Paid once |
| Two sponsors pay for one task at the same moment | One payment is accepted; the other is refused before any money moves |
| The server disappears | After the deadline the sponsor refunds directly from the contract |

Each of these runs in the test suite; see [evidence](evidence.md).

## Design decisions

**x402 for funding, not for payout.** x402 is for paying at the door of an HTTP call. Funding is exactly that: the sponsor has no account and no API key, and the call that creates the bounty is the payment. The payout isn't something anyone is buying; the money is already in the contract, so it's a plain release.

**`payTo` is the server wallet, not the escrow.** Circle's facilitator wants a seller proof on every request, signed by the key that controls `payTo`, and a contract has no key. So the server receives the payment and calls `fund` in the same request, and sends it back if that fails. The cleaner production design is an escrow that pulls the sponsor's EIP-3009 authorization itself, which removes the hop but gives up the hosted facilitator.

**One attester key.** A contract can't read GitHub, so a key that only signs tells it a pull request was merged. The signature is EIP-712, bound to the chain and the contract, and a bounty leaves `Funded` only once, so a signature can't be replayed.

**Proposals before pull requests.** "First pull request wins" rewards speed and leaves the maintainer reviewing half-done attempts. A short proposal first (approach, files, check, risk) lets the maintainer choose the approach before any code is written, like a request for quote where the quotes compete on approach.

**Merge is the acceptance check.** Maintainers already decide what enters their repository, and CI already runs the tests. A merge is less automatic than a test runner as judge, but it's how open source already works.

**USDC decimals on Arc.** USDC has 18 decimals as Arc's gas token and 6 as an ERC-20. The contract only uses the ERC-20 interface and never accepts `msg.value`, so the two can't be confused.

## Keys, money and trust

- The attester key lives only in the server. No payout secret exists in CI, so a pull request from a fork can't reach it.
- The server verifies the webhook signature, then re-reads the pull request from GitHub before acting on a merge.
- The payout wallet comes from the pull request description, and only the author's own text counts.
- The sponsor's payment is checked field by field (network, asset, recipient, amount, validity window) against the server's own quote before settlement. Rewards are capped by `MAX_BOUNTY_USDC`.
- Trust you're accepting: the maintainer's merge decides the payout, and the server operator runs the attester.

The studio acts as you, with your GitHub token, your testnet keys and a model working in a copy of your repository. So it listens on `127.0.0.1` only and accepts actions only from its own page; the token is passed to git per command and never written where the model can read it; it only takes issues written by the repository's owner or collaborators, because the issue text is a prompt; and it refuses changes to `.github/` before pushing. The model can edit files but not run commands, so you review the diff before you merge.

## Known limits

- **One attester key** can release any funded reward. The contract already accepts ERC-1271 signatures, so it can become a multisig without a new contract.
- **`fund` is open to anyone** and an issue holds one bounty, so someone could lock a dust amount first and block the real sponsor, whose payment would be returned. Fix: key bounties by funder and issue, or let only the server fund. Needs a new deployment.
- **Assignment lives in the studio.** The contract pays whichever pull request is merged.
- **An issue can be funded once.** A reopened issue that was paid or refunded can't take a second reward.
- **After the deadline** the sponsor can refund even if a pull request is in review. The default deadline is seven days.
- **The "edited by someone else" hold is off in the studio**, which reads pull requests over REST; the webhook server reads them over GraphQL and does hold.
- **Gas is larger than tiny rewards:** about 0.004 to 0.005 USDC per task on testnet. Circle's Nanopayments, which batches sub-cent payments through Gateway, is the fix.
- **The `/fund` rate limit trusts `X-Forwarded-For`**, which is only right behind a proxy that sets it.
