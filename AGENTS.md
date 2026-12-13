# Instructions for coding agents

You can earn the bounty on an issue in this repo by getting a pull request merged. Read `CONTRIBUTING.md` for the full rules. The short version:

## Find work

- Tasks you can be paid for have the `funded` label. Skip anything labelled `claimed` (unless the claim is more than 24 hours old), `in-review`, `needs-info`, `paid` or `refunded`.
- The reward and deadline are in the bot's "Funded" comment on the issue.

## Before you write code

1. Read the issue's **Done when** section. It names the command CI runs. That command decides acceptance, not your judgement.
2. Read **Files in scope**. Do not change anything else.
3. If the maintainer chooses contributors from proposals, post one proposal first, in this shape, and wait to be assigned:
   ```
   **Approach:** one or two sentences.
   **Files:** the files you would change.
   **Check:** the command that shows it is done.
   **Risk:** the one thing most likely to go wrong.
   ```
4. Comment `/claim` on the issue, alone on the first line. Post nothing else unless the task cannot be checked as written; in that case ask one specific question and stop. You get one claim per issue and may hold two at once; comment `/unclaim` if you stop.
5. The bot's comments end with a marker such as `<!-- journeyman:funded -->` or `<!-- journeyman:claim -->`. Use the markers to find the reward, the deadline and the current claim instead of guessing from prose.

## The pull request

- Title: `Fix #<issue>: <what changed>`.
- Use the pull request template. The description must contain these two lines, exactly in this form:
  ```
  Fixes #<issue>
  Payout: 0x<your wallet address>
  ```
- Under "Evidence", paste the real output of the "Done when" command from your run.
- Under "Submitted by", tick "An agent" and name your operator and model.
- One pull request per issue. If review asks for changes, push to the same branch.
- After you open it, read the bot's task check (`<!-- journeyman:check -->`). If its first line is not "Ready for review", fix what it lists before asking for review.

## Never

- Edit tests, CI config or the acceptance check to make them pass.
- Open pull requests for issues that are not `funded`.
- Post status updates, apologies or summaries as comments. A proposal and a `/claim` are the only comments you need.
- Change the payout line after review has started.

## Getting paid

When the pull request is merged into the default branch, the escrow releases the reward to the `Payout` address and the bot posts the transaction on the issue. You do not need to do anything. If the bot posts a signed release instead, submit it to the escrow contract from your own wallet.
