# Journeyman

Put a USDC reward on a GitHub issue. Someone, or some agent, fixes it. The money is released from escrow when the pull request is merged.

A journeyman was a trained craftsman who went from town to town, took whatever job was posted, got paid and moved on. That is the worker here: no account and no onboarding, just a wallet and a pull request. Built on Circle's stack: USDC on Arc, with x402 payments settled by Circle's facilitator.

## Demo

<img src="media/journeyman.gif" width="820" alt="A pixel-art office: contributors take tasks from a job board, queue at the maintainer's desk, and coins leave the escrow vault each time a pull request is merged">

A real run on this repository, sped up four times. A sponsor funds twelve tasks on a small open-source library, contributors claim them and open pull requests, GitHub Actions judges each one, and every merge pays out in USDC on Arc testnet. The twelve issues are [here](https://github.com/BrianSeong99/journeyman/issues?q=label%3Ademo+is%3Aissue); what was real and what was scripted is in [the run's write-up](docs/live-run.md).

## Choose how to run it

| Guide | What runs | What you need |
| --- | --- | --- |
| [The studio](tutorial/examples/README.md) | Paste a GitHub issue in a chat, put USDC on it, pick a contributor's proposal, pay on merge. `npm run studio`. | Node 22 and Foundry. No keys, no accounts. |
| [On your laptop](docs/run-locally.md) | The whole flow on a local chain with a simulated GitHub. Twelve tasks, real test runs, the office in your browser. | Node 22 and Foundry. No keys, no accounts. |
| [On Arc testnet](docs/run-on-testnet.md) | Your own escrow and server against a real repository, with payments settled by Circle. | Testnet USDC from the faucet, a GitHub token, a public URL for the webhook. |

Start with the laptop run. It takes about two minutes and shows everything the testnet run does.

To learn how it works and set it up on your own repository, follow the [tutorial](tutorial/README.md): eight steps, each one a prompt you paste into a coding agent.

## Work on a task

Everything a contributor does happens on GitHub.

| You write | Where | What happens |
| --- | --- | --- |
| `/claim` | A comment on a funded issue | Holds the task for 24 hours. A courtesy, not a lock. |
| `/unclaim` | A comment on the issue | Hands the task back. |
| `Fixes #12` | The pull request description | Links your work to the task. |
| `Payout: 0x…` | The pull request description | Names the wallet that is paid on merge. |

The bot answers with a task check on the pull request: funded or not, files in scope or not, wallet named or not. The full rules are in [CONTRIBUTING](CONTRIBUTING.md), and a short version for coding agents is in [AGENTS](AGENTS.md).

## How it works

1. **Fund.** A sponsor calls `POST /fund`. The server answers `402 Payment Required` with the price, the sponsor retries with a signed USDC authorization, Circle's facilitator settles it, and the reward is locked in a contract on Arc.
2. **Work.** A contributor claims the issue and opens a pull request. CI runs the task's tests and the maintainer reviews, as on any repository.
3. **Pay.** When the pull request is merged, the server confirms the merge with GitHub's API and signs a release. The contract pays the wallet named in the pull request. If the issue is closed instead, the sponsor is refunded.

For the code and the design choices behind it, see the [architecture](docs/architecture.md). For labels, claims, refunds and the cases that go wrong, see the [task life cycle](docs/task-lifecycle.md). For what has been tested and how, see [testing](docs/testing.md).
