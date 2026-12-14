# AGENTS.md

Instructions for a coding agent working in this repository. Read this first; it's enough to set up, run, test and change Journeyman without asking.

Journeyman puts a USDC reward on a GitHub issue and pays it when the pull request is merged. Funding is one x402 call settled by Circle's facilitator; the reward waits in an escrow contract on Arc; an attester key signs the release after the server confirms the merge with GitHub.

## Set up

Needs Node 22 or later and [Foundry](https://getfoundry.sh) (`forge` and `anvil` on your PATH).

```bash
make setup     # contract libraries and npm packages; run once
npm test       # 30 contract tests and 55 server tests, about two minutes
```

If `npm test` passes, the setup is right. Setup and the tests need no keys or accounts: the tests run against a local chain and a fake GitHub. The studio itself only runs for real; see `tutorial/01-set-up.md`.

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Everything: `forge test`, then the server's type check and tests |
| `npm run test:contracts` | Contract tests only (`cd contracts && forge test`) |
| `npm run test:server` | Builds the contract, type-checks and tests the server |
| `cd web && npx tsc --noEmit` | Type-checks the studio page (not part of `npm test`) |
| `npm run studio` | The studio on http://localhost:8787/#studio, against real GitHub and Arc testnet. Needs `npm run keys`, the GitHub CLI and the Claude Code CLI signed in. It posts to GitHub and moves testnet USDC, so don't start it unless asked. |
| `npm run keys` | Creates testnet keys in `server/.testnet-keys.json`; `-- --deploy` deploys an escrow for them |
| `npm run adopt -- <path>` | Copies the task form, templates, labels and contributor rules into another repository |
| `node demo/fibonacci/check.mjs [language]` | Checks the Fibonacci demo implementations |

## Where things are

| Path | What's there |
| --- | --- |
| `contracts/src/IssueEscrow.sol` | The escrow: `fund`, `release`, `refund`. Tests in `contracts/test/`. |
| `server/src/x402.ts`, `client.ts` | The x402 requirement, payload checks, and the buyer side |
| `server/src/settle/` | Settlement: `circle.ts` (Circle's facilitator) and `local.ts` (local chain) |
| `server/src/service.ts` | The whole task life cycle: quote, fund, claim, pull requests, release, refund |
| `server/src/app.ts` | HTTP routes: `POST /fund`, the GitHub webhook, read APIs |
| `server/src/attester.ts`, `chain.ts`, `github.ts` | Signing, the contract client, the GitHub client |
| `server/scripts/studio.ts`, `server/studio/agents.ts` | The studio and its contributors |
| `server/test/` | Vitest tests; `helpers.ts` sets up a local chain and a fake GitHub |
| `web/src/` | The studio page (`Studio.tsx`) and the pixel office |
| `demo/` | Projects the demos pay for; see `demo/README.md` |
| `blog/` | The blog post: a walkthrough of the build, with code |
| `tutorial/` | How to use it, step by step |
| `docs/` | `architecture.md` (design, trust, limits) and `evidence.md` (real runs and tests) |
| `server/adopt/AGENTS.md` | The contributor rules that `npm run adopt` gives other repositories |

To understand the code, read `docs/architecture.md`, then follow one payment: `x402.ts` → `client.ts` → `settle/circle.ts` → `service.ts` (`quote`, `fund`, `onPullMerged`, `releaseFor`) → `IssueEscrow.sol`.

## When you change something

- Run `npm test` before you commit, and `cd web && npx tsc --noEmit` if you touched `web/`.
- Money paths need a test with every change: `assertMatches` in `x402.ts`, `fund` and `releaseFor` in `service.ts`, and `IssueEscrow.sol`.
- The escrow deployed on Arc testnet can't be changed. A contract change only reaches live mode after a new deployment (`npm run keys -- --deploy`).
- Never commit keys or credentials: `server/.testnet-keys.json`, `server/.apps/`, `.env` and `server/data/` are ignored by git and must stay that way. Never print a private key.
- Don't post to GitHub (issues, comments, pull requests) or send testnet transactions unless the person you work for asks.
- Keep docs in step with behaviour: `docs/`, `tutorial/` and the README describe the commands above. Use relative links.
- Commits and pull requests carry no AI co-author or attribution lines.

## Working a funded issue here

This repository takes paid contributions too. If you're here to earn a bounty, follow the rules in [server/adopt/AGENTS.md](server/adopt/AGENTS.md): propose first, `/claim` once assigned, and put `Fixes #N` and `Payout: 0x…` in the pull request description.
