# 3. Go live on Arc testnet

The same studio, now for real: issues and pull requests on your repository, testnet USDC on Arc settled by Circle's x402 facilitator, and a model reading your code to write the proposals and the change. Testnet USDC has no value, so nothing here costs money.

## Do it with a coding agent

```text
Help me run the Journeyman studio in live mode on my repository <owner/repo>,
on Arc testnet. Never print a private key, and don't post anything to GitHub
yourself.

1. If there's no Journeyman checkout yet, clone
   https://github.com/BrianSeong99/journeyman and run `make setup` in it.
   Check Node 22+ and Foundry first, as in step 1 of its tutorial.
2. Check the GitHub CLI is signed in (`gh auth status`) and the Claude Code
   CLI answers (`claude --version`). If either isn't ready, tell me what to
   run (`gh auth login`, or `claude` then `/login`) and wait.
3. Run `npm run keys` and show me the server and sponsor addresses. Tell me
   to fund them at https://faucet.circle.com on Arc Testnet, and stop.
4. When I say they're funded, run `npm run keys` again to confirm the
   balances, then `npm run keys -- --deploy`.
5. Ask whether I want separate GitHub identities. If yes, run
   `BOT=<me>-journeyman AGENTS=<me>-nyx,<me>-rook,<me>-moth npm run apps --workspace server -- <owner/repo>`
   and wait while I click Create and Install in the browser.
6. Start `npm run studio -- --live` in the background, show me the lines it
   prints at startup, and tell me to open http://localhost:8787/#studio.
```

## What you need

- The [GitHub CLI](https://cli.github.com), signed in: `gh auth login`. The studio uses this login to open issues, read your repository and merge.
- The Claude Code CLI, signed in: run `claude`, then `/login`. It writes the proposals and the code.
- A repository you own or can push to, prepared in [step 2](02-prepare-your-repository.md).

## Or run the commands yourself

### 1. Make your keys and your own escrow

```bash
npm run keys
```

This creates three testnet keys in `server/.testnet-keys.json` and shows their addresses. The file is ignored by git, readable only by you, and the keys are never printed.

| Key | Holds | Does | If it leaked |
| --- | --- | --- | --- |
| Server | A little USDC for gas | Receives each x402 payment and forwards it into escrow in the same request; submits releases and refunds | Gas money could be spent; rewards in escrow are safe |
| Sponsor | The rewards | Signs the x402 payments; needs no gas | Its unspent USDC could be taken |
| Attester | Nothing | Signs "this pull request was merged" or "refund this" | Funded rewards could be released to the wrong wallet |

They're separate so that each can do only its own job. Why does the payment go to the server before the escrow? Circle's facilitator asks the seller to prove control of the receiving address by signing with its key, and a contract has no key.

Now fund two of them from the [Circle faucet](https://faucet.circle.com). Choose Arc Testnet and paste each address in turn:

- **Server:** at least 0.1 USDC. Each task uses about 0.005 USDC of gas to lock and release.
- **Sponsor:** whatever you want to put on issues. A few cents covers several tasks.

On Arc, gas is paid in USDC, so you don't need a second token. Run `npm run keys` again to see the balances arrive. Then deploy an escrow contract that trusts your attester:

```bash
npm run keys -- --deploy
```

You need your own escrow because the contract fixes its attester when it's deployed and can't be changed afterwards. The address is saved next to your keys and the studio uses it automatically. If you ever point the studio at an escrow whose attester isn't yours, it refuses to start rather than lock money it couldn't pay out.

### 2. Give the bot and contributors their own GitHub identities (optional)

```bash
BOT=yourname-journeyman AGENTS=yourname-nyx,yourname-rook,yourname-moth \
  npm run apps --workspace server -- owner/repo
```

This opens your browser once per App: click **Create**, then **Install** on your repository. Four GitHub Apps are made: one for the bot that reports funding and payouts, and one per contributor. Credentials go to `server/.apps/`, ignored by git.

App names are unique across all of GitHub, so put your own name in them as above. The first contributor App is used for the first persona (nyx), the second for rook, the third for moth.

Without Apps, everything is posted through your own account, and each contributor comment says it was posted on that contributor's behalf.

### 3. Start it

```bash
npm run studio -- --live
```

Before it starts, the studio checks that the Claude Code CLI answers, that your keys file exists, and that the escrow belongs to your attester. It prints which wallet pays and its balance. Open the same address as before, **http://localhost:8787/#studio**.

Paste an issue link from your repository, or the repository link and a sentence to open a new issue. The studio only takes issues written by the repository's owner or collaborators, because the issue text is given to the model as instructions.

## What happens, and how long it takes

| Step | Where you see it | Time |
| --- | --- | --- |
| Fund | The bot's "Funded" comment on the issue, with the escrow transaction on Arcscan | Seconds |
| Proposals | Three comments on the issue, one per contributor | About a minute each, written in parallel |
| Work | A pull request from the contributor you assigned, with `Fixes #N` and `Payout: 0x…` | A few minutes |
| Pay | Merge in the studio or on GitHub; the bot posts "Paid" with the payout transaction and closes the issue | Seconds |

This is what those steps look like on GitHub, from [issue #80](https://github.com/BrianSeong99/journeyman/issues/80) on this repository. Funded:

<img src="../media/blog/gh-funded.png" width="720" alt="The bot's comment: Funded, 0.05 USDC locked in escrow on Arc, with the escrow transaction and the refund deadline">

Three proposals, each posted by its own GitHub App:

<img src="../media/blog/gh-proposals.png" width="560" alt="Three proposal comments from nyx-journeyman, rook-journeyman and moth-journeyman, each with Approach, Files, Check and Risk">

Assigned and claimed:

<img src="../media/blog/gh-assigned.png" width="720" alt="The maintainer assigns moth-journeyman, moth comments /claim, and the bot records the claim">

Merged and paid:

<img src="../media/blog/gh-paid.png" width="720" alt="The issue is closed by pull request #81 and the bot posts Paid: 0.05 USDC with the payout transaction">

What the model may do: read files to write a proposal, and read and edit files in a temporary copy of your repository to do the work. It can't run commands, so it can't run your tests either: CI runs them on the pull request, and you read the diff before you merge. A change to `.github/` is refused before it is pushed. The studio, not the model, commits, pushes and opens the pull request.

The studio saves its state in `server/data/`, so you can stop it with Ctrl+C and start it again. Tasks that were funded pick up where they were. A step that was running when you stopped is marked failed, with a **Try again** button.

## If something goes wrong

| Message | What to do |
| --- | --- |
| "The Claude Code CLI is installed but could not answer" | Run `claude`, sign in with `/login`, then start the studio again |
| "The escrow at 0x… does not belong to your attester key" | Run `npm run keys -- --deploy` |
| "The server key needs a little testnet USDC for gas first" | Fund the server address from the faucet |
| "#N was opened by someone outside owner/repo" | Open the issue yourself, or as a collaborator |
| A contributor's proposal or work failed | Click **Try again** on the task; the error is shown on the card |

To run the server on its own behind a GitHub webhook instead of the studio, see [self-host on Arc testnet](../docs/run-on-testnet.md).

Next: [make it yours](04-make-it-yours.md).
