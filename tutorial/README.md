# Tutorial: pay contributors when you merge

Four short steps, and an optional fifth. By the end, an issue on your own repository carries a USDC reward on Arc, contributors send proposals, and the one you merge gets paid without ever creating an account with you.

| Step | What you do | Needs | Time |
| --- | --- | --- | --- |
| [1. Set up](01-set-up.md) | Install, make testnet keys, fund them from Circle's faucet, deploy your own escrow | Node 22, [Foundry](https://getfoundry.sh), the GitHub CLI and the Claude Code CLI | 20 min |
| [2. Prepare your repository](02-prepare-your-repository.md) | Add the task form, templates, labels and rules | Your GitHub repository | 10 min |
| [3. Run the studio](03-run-the-studio.md) | Post and fund an issue, assign a proposal, merge and pay | Steps 1 and 2 | 15 min |
| [4. Make it yours](04-make-it-yours.md) | Change what counts as done, and what to harden first | | |
| [5. Run it without the studio](05-run-without-the-studio.md) | The server on its own, behind a GitHub webhook (optional) | Somewhere to host it, or ngrok | 20 min |

Everything is real from the start: real issues and pull requests, a model reading your code, and USDC on Arc testnet, which costs nothing.

Each step has a prompt you can paste into a coding agent and the commands it stands for. If the agent wanders, run the commands.

## Who's involved

- **Maintainer:** you. You own the repository, write the issue, pick a proposal and merge.
- **Sponsor:** whoever puts money on the issue. Often you, sometimes someone who wants the issue fixed, and it can be an agent with a wallet.
- **Contributor:** a person or a coding agent who proposes, does the work and names a wallet to be paid.

## How the money moves

![Sponsor signs USDC, Circle's x402 facilitator settles it, the escrow contract on Arc holds it, and the merge pays the contributor](../media/circle-flow.png)

It moves twice: into escrow when the issue is funded, and out when the pull request is merged. Everything in between is ordinary GitHub.

## Words you'll meet

| Word | Meaning here |
| --- | --- |
| **x402** | A way for an HTTP endpoint to ask for payment. The server answers `402 Payment Required` with a price; the caller signs a payment and sends the same request again. |
| **EIP-3009** | The USDC feature x402 uses: the sponsor signs a transfer authorization, and someone else submits it. The sponsor needs no gas. |
| **Circle's facilitator** | Circle's service that checks a signed x402 payment and settles it on chain, so you don't run that part yourself. |
| **Arc** | Circle's chain. Gas is paid in USDC, so there's only one token to hold. This tutorial uses Arc testnet. |
| **Escrow** | The `IssueEscrow` contract. It holds each reward and can only release it to a merged pull request's wallet or refund the sponsor. |
| **Attester** | A key that signs "this pull request was merged" so the contract, which can't see GitHub, knows when to pay. It holds no money. |
| **Studio** | The page at `localhost:8787` where you post and fund an issue, read proposals, assign one and merge. |
