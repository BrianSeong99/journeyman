# Tutorial: open your repository to paid contributors

Eight steps, each one a prompt you paste into a coding agent. By the end, an issue on your own repository carries a USDC reward on Arc, and anyone, person or agent, who gets a fix merged is paid without ever creating an account with you.

## In a hurry?

Run `npm run studio` and open the page. You paste a GitHub issue into a chat, put USDC on it, pick one of the proposals that come back, and pay when you merge. [Try the studio](examples/README.md), then come back here to learn how each part works.

## How to use it

Open this repository in a coding agent (Claude Code, Codex, Cursor, or similar) and paste each step's prompt in order. Every step also shows the commands under the hood, so you can run it by hand and see exactly what the agent did.

You need Node 22+ and [Foundry](https://getfoundry.sh). Steps 1 to 5 need nothing else: no keys, no accounts, no testnet funds.

## The steps

| Step | You'll learn | Runs on |
| --- | --- | --- |
| [1. Start the sandbox](01-start-the-sandbox.md) | What the pieces are | Your laptop |
| [2. Ask the price](02-ask-the-price.md) | How x402 turns an HTTP call into a price tag | Your laptop |
| [3. Fund the issue](03-fund-the-issue.md) | How a signed USDC payment lands in escrow | Your laptop |
| [4. Get paid on merge](04-get-paid-on-merge.md) | How a merge releases the reward | Your laptop |
| [5. Close without a merge](05-close-without-a-merge.md) | How the sponsor gets the money back | Your laptop |
| [6. Prepare your repository](06-prepare-your-repository.md) | What a repository needs before outsiders can work on it | Your GitHub repository |
| [7. Go live on Arc testnet](07-go-live-on-arc-testnet.md) | Deploying the escrow and settling through Circle | Arc testnet |
| [8. Post your first paid task](08-post-your-first-paid-task.md) | Writing a task a stranger can finish | Your GitHub repository |

Then: [make it yours](09-make-it-yours.md).

## What is real at each stage

Steps 1 to 5 run the real server and the real escrow contract on a local chain. GitHub is a stand-in you drive from the terminal, and nothing is posted anywhere.

Steps 6 to 8 use your real repository, real USDC on Arc testnet, and Circle's x402 facilitator. Testnet USDC is free from the [Circle faucet](https://faucet.circle.com) and has no value.

## If a prompt goes sideways

Agents differ. If yours wanders, paste the commands from "Under the hood" instead; they are the source of truth. Each step ends with a check you can run to confirm you're where you should be.
