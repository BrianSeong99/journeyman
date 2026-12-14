# 3. Run the studio

Now the whole loop on your own repository: open an issue, fund it, read three proposals written by a model that read your code, assign one, review its pull request and merge to pay. The screenshots below are from a real run on this repository, [issue #80](https://github.com/BrianSeong99/journeyman/issues/80).

## Do it with a coding agent

```text
Start the Journeyman studio for my repository <owner/repo>.

1. If Journeyman isn't set up on this machine yet (no
   server/.testnet-keys.json, or no deployed escrow), do step 1 of its
   tutorial first: tutorial/01-set-up.md.
2. If my repository doesn't have .github/ISSUE_TEMPLATE/bounty.yml yet, do
   step 2 first: tutorial/02-prepare-your-repository.md.
3. Start `npm run studio` in the background from the Journeyman folder and
   show me the lines it prints at startup.
4. Tell me to open http://localhost:8787/#studio, then stay out of the way:
   I'll post, fund, assign and merge in the page myself.
```

## Or start it yourself

```bash
npm run studio
```

Before it starts, the studio checks that the Claude Code CLI answers, that your keys exist, and that the escrow belongs to your attester. It prints which wallet pays and its balance. Open **http://localhost:8787/#studio**.

## Walk through it

**1. Post an issue.** Paste your repository link and write the issue in a sentence or two; the first line becomes the title. Or paste the link of an issue you've already opened. The studio only takes issues written by the repository's owner or collaborators, because the issue text is given to the model as instructions.

Not sure what to post? Try it on a fork of this repository with one of the ready-made [Fibonacci issues](../demo/fibonacci/README.md#issues-to-post-from-the-studio): add a Python, Rust or Go version, checked by the same script.

**2. Fund it.** Pick a reward, for example 0.05 USDC. Under the bot's reply you'll see `POST /fund → 402 Payment Required → signed → 0.05 USDC in escrow`: the server named a price, the sponsor key signed a USDC authorization, Circle settled it, and the escrow locked it. On GitHub the bot confirms with the transaction:

<img src="../media/blog/gh-funded.png" width="720" alt="The bot's comment: Funded, 0.05 USDC locked in escrow on Arc, with the escrow transaction and the refund deadline">

**3. Read the proposals.** Three contributors read your repository and each proposes an approach, the files they'd change, how you'd check it, and the main risk. They arrive on the board and as comments on the issue, about a minute each.

<img src="../media/tutorial/studio-proposals.png" width="820" alt="The studio board for issue #80: three proposals side by side from nyx, rook and moth, with moth's marked Assigned">

**4. Assign one.** Pick the approach you like. The studio posts the assignment on the issue, the contributor claims it, and the model makes the change in a fresh copy of your repository. A few minutes later its pull request appears, with `Fixes #N` and `Payout: 0x…` in the description and the diff on the board.

<img src="../media/tutorial/studio-pull-request.png" width="820" alt="The pull request card for #81 with its summary and diff, and the task's timeline from issue opened to paid">

**5. Review and merge.** Read the diff; CI runs on the pull request like any other. Click **Merge and pay**, or merge on GitHub. The attester signs the release, the contract pays the wallet in the pull request, and the bot posts the payout and closes the issue:

<img src="../media/blog/gh-paid.png" width="720" alt="The issue is closed by pull request #81 and the bot posts Paid: 0.05 USDC with the payout transaction">

## What the model may do

It reads files to write a proposal, and reads and edits files in a temporary copy of your repository to do the work. It can't run commands, so it can't run your tests: CI does that on the pull request, and you read the diff before you merge. A change to `.github/` is refused before it is pushed. The studio, not the model, commits, pushes and opens the pull request, and your GitHub token is never written where the model can read it.

The studio saves its state in `server/data/`, so you can stop it with Ctrl+C and start it again. Funded tasks pick up where they were. A step that was running when you stopped is marked failed, with a **Try again** button.

## If something goes wrong

| Message | What to do |
| --- | --- |
| "No testnet keys at …" | Do [step 1](01-set-up.md) first |
| "The Claude Code CLI is installed but could not answer" | Run `claude`, sign in with `/login`, then start the studio again |
| "The escrow at 0x… does not belong to your attester key" | Run `npm run keys -- --deploy` |
| "#N was opened by someone outside owner/repo" | Open the issue yourself, or as a collaborator |
| A proposal or the work failed | Click **Try again** on the task; the error is shown on the card |
| Port 8787 in use | `PORT=8788 npm run studio`, and open that port instead |

To run the server on its own behind a GitHub webhook instead of the studio, see [self-host on Arc testnet](../docs/run-on-testnet.md).

Next: [make it yours](04-make-it-yours.md).
