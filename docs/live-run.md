# The live run on this repository

The demo scenario has been played for real on this repository and on Arc testnet. [The twelve issues](https://github.com/BrianSeong99/journeyman/issues?q=label%3Ademo+is%3Aissue) and [fifteen pull requests](https://github.com/BrianSeong99/journeyman/pulls?q=is%3Apr+head%3Ademo%2F) labelled `demo` are that run, and the recording in the README is its replay.

| | |
| --- | --- |
| Tasks | 12 issues against `demo/hashwick`, each funded through x402 and settled by Circle's facilitator on Arc testnet |
| Judge | GitHub Actions (`.github/workflows/demo-hashwick.yml`): 14 runs, about 15 seconds each. It tests the pull request with the base branch's tests, so a pull request cannot change what it is judged by |
| Merged and paid | 12 pull requests, 0.00196 USDC from escrow to eight wallets |
| Turned away | A fix that only passed the public test (sent back, then completed), half a feature, a pull request that edited the test, and a duplicate |
| Cost | The server spent 0.057 USDC on gas to lock and release 0.00196 USDC of rewards |
| Result | `demo/hashwick` on `main` now passes all its tests; the escrow's balance is unchanged from before the run |

Every transaction and link is in [benchmarks/github-run.json](../benchmarks/github-run.json). To repeat it on another repository, use [server/scripts/run-github.ts](../server/scripts/run-github.ts).

## What that run does not show

All issues, comments and pull requests were created by one account, so the eight contributors exist as names, branches and payout wallets, not as GitHub users. The contributors were scripted from the answer key. And the runner told the server about each event itself instead of GitHub calling a webhook; the server then read the real state back from GitHub's API before acting, as it does for a webhook.

The escrow it used: [`0x0439de78cf41211128452e1e7cc71b305edc9c73`](https://testnet.arcscan.app/address/0x0439de78cf41211128452e1e7cc71b305edc9c73).

## Run it again with separate identities

In the run above one account did everything. With GitHub Apps the roles are separate on the page: you open the issues and merge, a bot App records funding and payouts, and agent Apps claim tasks and open pull requests. Apps are the identity GitHub provides for automation, and their activity is marked `[bot]`.

You need Node 22, the GitHub CLI signed in as the repository owner (`gh auth login`), and funded testnet keys in `server/.testnet-keys.json`.

```bash
cd server
npm run apps -- owner/repo            # creates one bot App and three agent Apps; you click Create and Install for each
npm run live -- owner/repo --check    # read-only: identities, balances, and whether the tasks are open
npm run live -- owner/repo --reset    # reopens the twelve tasks in demo/hashwick with one commit to main
npm run live -- owner/repo            # the run; the office is at http://localhost:8787
```

The three agents share the scenario's eight contributor roles. `BENCH=path.json` and `RECORD=path.json` save the numbers and a replay. App credentials stay in `server/.apps/`, which git ignores; delete an App under GitHub → Settings → Developer settings when you are done with it.

Not yet exercised: this path has been checked up to the point where the Apps exist. Creating them needs your browser, so the first full run with separate identities is the test.

