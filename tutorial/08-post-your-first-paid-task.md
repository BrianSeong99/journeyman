# 8. Post your first paid task

You'll write a task a stranger can finish, put real testnet USDC on it, and watch it get paid. Pick something small and real: a failing test, a broken link, a missing example.

## Prompt

```text
Help me post my first paid task on <owner/repo>. Look through my repository
at <path to your repo> and propose three small tasks that a stranger could
finish in under an hour and that CI can check with one command. For the one
I pick, draft the issue using the fields in .github/ISSUE_TEMPLATE/bounty.yml:
Goal, Done when (one runnable command), Files in scope, Out of scope, Size.
Show me the draft and wait. Do not create the issue until I say so.
```

Once the issue exists and the bot has answered "Open for funding":

```text
Fund issue <N> on <owner/repo> with 0.01 USDC from the sponsor key in
server/.env, using the fund script. Show me the two transactions on
https://testnet.arcscan.app and the bot's comment on the issue.
```

## Under the hood

Create the issue from the "Bounty task" form on GitHub. The form applies the `bounty` label, and the bot replies within a few seconds.

Fund it:

```bash
npm run fund -- owner/repo <N> 0.01
```

It reads the sponsor key (`REQUESTER_PRIVATE_KEY`) and the server address (`PUBLIC_URL`) from `server/.env`. The script is the same `payFetch` you read in step 3: ask, get a 402, sign, retry.

## You should see

On the issue, in order:

1. **Open for funding.** The bot confirms the task is complete enough to fund.
2. **Funded: 0.01 USDC, locked in escrow on Arc**, with the escrow transaction and the refund date.

The issue is now labelled `funded`. Anyone who finds it can work on it.

## Now let someone in

This is the step the whole tutorial was for. To get paid, a contributor needs nothing from you:

- They comment `/claim`.
- They open a pull request with `Fixes #<N>` and `Payout: 0x…`.
- You review it like any other pull request, and merge it if it's right.

Try it once yourself from a second GitHub account or with a coding agent pointed at your `AGENTS.md`, so you see what a contributor sees. When you merge, the bot posts **Paid** with the payout transaction.

If nobody takes it, close the issue as "not planned" and the sponsor is refunded, exactly as in step 5.

## Writing tasks that get finished

| Do | Because |
| --- | --- |
| Make "Done when" one command that exits 0 or not | It decides acceptance, so nobody argues about it afterwards |
| List the files in scope | A pull request that touches anything else is flagged by the bot |
| Keep it under an hour of work | Small tasks get claimed. Large ones get abandoned half done |
| Keep the test out of scope | Otherwise the cheapest fix is to edit the test |

## Check

Your issue shows the `paid` label and a payout transaction on [testnet.arcscan.app](https://testnet.arcscan.app). Your repository is open for paid work.

Next: [make it yours](09-make-it-yours.md).
