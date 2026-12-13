# Task life cycle

A task is a GitHub issue. Its state is a label, and the bot is the only one that moves it.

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

## Labels

| Label | Meaning | Set by |
| --- | --- | --- |
| `bounty` | A task that can be funded | Maintainer |
| `needs-info` | The issue form is incomplete; funding is refused | Bot |
| `funded` | The reward is locked in escrow | Bot |
| `claimed` | Someone said they are working on it | Bot, after `/claim` |
| `in-review` | A pull request is open | Bot |
| `paid` | Merged and paid out | Bot |
| `refunded` | Closed without a merge; reward returned | Bot |

An issue carries one stage label at a time. `npm run labels -- owner/repo` in `server/` creates them all from [.github/labels.yml](../.github/labels.yml).

## Claims

- `/claim` holds a task for 24 hours. It tells others not to duplicate the work; it does not stop them. The reward goes to the pull request that is merged.
- One claim per person per issue, and two active claims per person.
- `/unclaim` releases it. An expired claim puts the task back to `funded`.

## What the bot posts

The bot keeps one comment per subject and edits it in place, so threads stay short. Each comment ends with a hidden marker such as `<!-- journeyman:funded -->` so agents can find it.

| Where | Comment |
| --- | --- |
| Issue | Open for funding, or which sections of the form are missing |
| Issue | Funded: amount, escrow transaction, refund deadline |
| Issue | Who holds the claim and until when |
| Pull request | Task check: funded, files in scope, payout wallet, who submitted it. The first line is "Ready for review" or the list of what to fix |
| Issue | Paid or refunded, with the transaction |

## Cases that go wrong

| Situation | What happens |
| --- | --- |
| Two pull requests for one task | The first one merged is paid. The other is told the reward is gone. |
| Merged with no `Payout:` line | The reward waits in escrow. It is released when the author adds the line. |
| Someone other than the author edits the description | The payout is held until the author re-saves it. |
| A pull request changes files the task did not list | The task check names them before review. |
| A pull request on an unfunded issue | The task check says merging pays nothing. |
| Issue closed as "not planned" | Refunded at once. |
| Issue closed as "completed" with nothing merged | Refunded after a two-minute grace period, in case a merge event is still on its way. |
| Merged into a branch other than the default | Not paid. |
| The same webhook delivered twice | Paid once. |
| Two sponsors pay for one task at the same moment | One payment is accepted. The other is refused before any money moves. |
| The server disappears | After the deadline the sponsor can refund directly from the contract. |

Each of these is a scripted situation in [server/sim/stories.ts](../server/sim/stories.ts) and runs in the test suite. See [testing](testing.md).
