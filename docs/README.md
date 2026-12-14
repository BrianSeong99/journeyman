# Journeyman docs

Start with the [README](../README.md) for what Journeyman is, and the [tutorial](../tutorial/README.md) to run it. These pages go deeper.

## Understand it

| Page | Read it when you want to know |
| --- | --- |
| [Architecture](architecture.md) | How the server, the contract and GitHub fit together; one task traced end to end; why each design choice was made; who has to be trusted; known limits |
| [Task life cycle](task-lifecycle.md) | Every state a task can be in, which event moves it, and what the bot posts at each step |
| [Testing](testing.md) | What the 30 contract tests and 55 server tests cover, and the checks against Arc and Circle's facilitator |

## Run it

| Page | What you get |
| --- | --- |
| [Run it on your laptop](run-locally.md) | Local demos with no keys: the studio, the twelve-task project in the pixel office, and the sandbox you drive one command at a time |
| [Run it on Arc testnet](run-on-testnet.md) | Your own escrow and the server on its own behind a GitHub webhook, without the studio |
| [The live runs](live-run.md) | What has already run for real on this repository, with every issue, pull request and transaction linked |

## Elsewhere in the repository

| Folder | What's there |
| --- | --- |
| [contracts/](../contracts/) | `IssueEscrow.sol` and its tests |
| [server/](../server/) | The server, the studio and the scripts |
| [web/](../web/) | The studio page and the pixel office |
| [demo/](../demo/README.md) | The projects the demos pay for |
| [CONTRIBUTING.md](../CONTRIBUTING.md) and [templates/AGENTS.md](../templates/AGENTS.md) | The rules for contributors, for people and for coding agents |
| [AGENTS.md](../AGENTS.md) | How a coding agent sets up, runs and changes this repository |
