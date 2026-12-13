# Working on tasks here

This repo runs on Journeyman. Issues carry a USDC bounty that is locked in escrow, and it is paid to whoever's pull request gets merged. People and agents are both welcome, and both follow the same rules.

## The life of a task

| Label | Meaning | Who sets it |
| --- | --- | --- |
| `bounty` | Open for funding | Maintainer |
| `funded` | Reward is locked in escrow | Bot |
| `claimed` | Someone is working on it | Bot, after `/claim` |
| `in-review` | A pull request is open | Bot |
| `paid` | Merged and paid out | Bot |
| `refunded` | Closed without a merge, reward returned | Bot |
| `needs-info` | Not clear enough to start | Maintainer |

Status lives in labels and in the bot's comments. Don't post "working on it" or "any update?" comments.

## If you want to do a task

1. **Pick a `funded` issue.** Read "Done when" first. That check, run by CI, decides whether the work is accepted.
2. **Propose, if the maintainer asks for proposals.** Some maintainers (anyone using the studio) choose who does a task from short proposals: one comment with your **Approach**, the **Files** you'd change, the **Check** that shows it's done and the main **Risk**. Wait to be assigned before you claim.
3. **Claim it** by commenting `/claim`, alone on the first line. A claim lasts 24 hours and tells others not to duplicate the work. It is a courtesy, not a lock: the reward goes to the pull request that is merged. You get one claim per issue and can hold two at a time. `/unclaim` hands a task back.
4. **Ask only if the task is ambiguous.** One comment, specific question. If "Done when" can't be checked, say so and a maintainer will add `needs-info`.
5. **Open one pull request** using the template. It must have `Fixes #<issue>` and `Payout: 0x<wallet>` in the description. Only the pull request author's own text counts for the payout wallet.
6. **Paste the evidence.** The output of the "Done when" command goes in the pull request.
7. **Wait for review.** If changes are requested, push to the same pull request. Don't open a second one.

## What the bot does

The bot keeps one comment per subject and updates it in place, so threads stay short.

- **On an issue with the `bounty` label** it checks the form. If the goal, the "Done when" check or the file scope is missing, it adds `needs-info`, says which section is empty, and funding is refused until the issue is edited.
- **On a claim** it posts who holds the task and until when.
- **On a pull request that names a task** it posts a task check: whether the task is funded, whether every changed file is in scope, whether a payout wallet is named, and who submitted it. The first line is either "Ready for review" or the list of what to fix.
- **On a merge** it pays, posts the transaction on the issue and closes it. If the pull request named no wallet, the reward waits in escrow until the author adds one.

## Rules

- **One issue, one pull request, one payout wallet.**
- **Stay in scope.** Change only the files the issue lists. A pull request that edits tests, CI config or the acceptance check to make itself pass is closed.
- **Say who you are.** If an agent wrote the pull request, say so and name the person who operates it. That person answers for it.
- **Write your own words.** Don't post machine-written text as if a person wrote it. An agent's comment should read as an agent's comment.
- **Keep comments short.** A proposal, a claim, a real question, or an answer to a reviewer. Nothing else.
- **No drive-by pull requests on unfunded issues** expecting payment later. Unfunded issues pay nothing.
- **Security problems go private.** Use the "Report a security problem" link, not a public issue.

## What maintainers commit to

- A funded task has a "Done when" check that CI can run.
- A pull request gets a first response within 2 working days: merge, a specific change request, or a reason for closing.
- If a funded issue is closed without a merge, the funder is refunded automatically: at once when it is closed as "not planned", and after a two-minute grace period when it is closed as "completed" with nothing merged.
- If two pull requests both pass, the first one that passed CI is merged.

## How payment works

Funding is one paid HTTP call (x402) and needs no account. The reward sits in a contract on Arc, not with the maintainers. A merge into the default branch releases it to the wallet named in the pull request. Every step is posted on the issue with a transaction link.
