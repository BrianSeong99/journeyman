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
