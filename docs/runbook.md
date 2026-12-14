# Runbook

Every command for one full run, from a fresh clone to a paid pull request, in order. Each block is ready to paste. For why things work the way they do, read the [architecture](architecture.md); for a guided version with a prompt per step, read the [tutorial](../tutorial/README.md).

The run uses the [Fibonacci demo](../demo/fibonacci/README.md): a tiny spec with a checker, so a machine can tell when a task is done. Everything runs on Arc testnet, where USDC has no value.

## 1. Install

You need Node 22+, [Foundry](https://getfoundry.sh), and the GitHub CLI (`gh`) and Claude Code CLI (`claude`), both signed in.

```bash
git clone https://github.com/BrianSeong99/journeyman && cd journeyman
make setup && npm test
```

## 2. Make keys and fund them

```bash
npm run keys
```

This creates `server/.testnet-keys.json` the first time, then prints three addresses and their balances:

| Key | Needs USDC | What it does |
| --- | --- | --- |
| Server | Yes, a little | Pays gas and forwards payments into escrow |
| Sponsor | Yes | Funds the rewards; needs no gas |
| Attester | No | Signs releases and refunds |

Fund the Server and Sponsor addresses at [faucet.circle.com](https://faucet.circle.com), network **Arc Testnet**. Run `npm run keys` again at any time to see the balances; it never replaces existing keys.

## 3. Deploy your escrow

```bash
npm run keys -- --deploy
```

This deploys `IssueEscrow` with your attester key and saves its address in the keys file. The studio uses it from then on. Skip this step only if you already deployed one.

## 4. Start the studio

```bash
git pull && npm run keys && npm run studio
```

Printing the keys first puts both addresses and balances at the top of the log, so you can top up before you fund anything. Then open:

```
http://localhost:8787/#studio
```

The studio listens on `127.0.0.1` only and acts with your GitHub token and testnet keys.

## 5. Post and fund an issue

In the studio chat, paste the repository link first:

```
https://github.com/BrianSeong99/journeyman
```

Then the issue. The first line becomes the title:

```text
Add a Python version of the Fibonacci demo
Add demo/fibonacci/python/ with fib.py and run.sh, following the spec in demo/fibonacci/README.md. Use python3 and the standard library only, no pip packages; run.sh runs `python3 fib.py "$@"` from its own folder and must be executable. Python ints are exact, so never convert to float. Reject anything that isn't digits only, including signs, spaces and decimals.
Done when: `node demo/fibonacci/check.mjs python` passes.
Files in scope: demo/fibonacci/python/ only. Don't change cases.json, check.mjs or other languages.
```

Fund it. Funding is one x402 call: the server quotes a price, the sponsor key signs a USDC authorization, Circle's facilitator settles it, and the reward is locked in escrow. The bot comments "Funded" on the issue with the transaction link.

More issues to try are in the [Fibonacci demo](../demo/fibonacci/README.md#issues-to-post-from-the-studio). A good issue names the tools, the traps, what counts as done, and the files in scope.

## 6. Pick a proposal

Three contributors read the repository and each comment a proposal: approach, files, check and risk. They usually arrive within a minute. Click **Assign** on the one you want. The contributor claims the task, writes the change and opens a pull request with `Fixes #N` and `Payout: 0x…` in the description.

## 7. Check the pull request

The pull request has its own number, which is not the issue number. Find it:

```bash
gh pr list --state open
```

Run the checker against it:

```bash
gh pr checkout <PR number> && node demo/fibonacci/check.mjs python && git checkout main
```

A pass looks like `✓ python: 17 cases`. CI runs the same checker on every pull request that touches `demo/fibonacci/`.

## 8. Merge and get paid

Merge the pull request on GitHub or in the studio. The server re-reads it from GitHub's API, takes the wallet from the description, signs a release, and the escrow pays that wallet. The bot comments "Paid" with the payout transaction.

To get the money back instead, close the issue without merging: the escrow refunds the sponsor.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Could not resolve to a PullRequest with the number of N` | `N` is the issue number, or the PR isn't open yet | `gh pr list --state all --limit 5` and use the number it shows. If the list is empty, wait for the studio to show the pull request. |
| `gh pr checkout` refuses because of local changes | Uncommitted files on `main` | Check the PR in a separate folder: `git fetch origin pull/<PR>/head:pr-check && git worktree add /tmp/pr-check pr-check && node /tmp/pr-check/demo/fibonacci/check.mjs python; git worktree remove /tmp/pr-check --force` |
| `No testnet keys at …` | Keys never created | `npm run keys` |
| `The escrow at … does not belong to your attester key` | The studio is pointing at someone else's escrow | `npm run keys -- --deploy` |
| `Live mode needs the Claude Code CLI` or `could not answer` | `claude` missing or signed out | Install it, run `claude`, sign in with `/login`, start the studio again |
| Funding fails with `insufficient_funds` | The Sponsor has too little USDC | Top up at [faucet.circle.com](https://faucet.circle.com) (Arc Testnet) and check with `npm run keys` |
| The server can't lock or release | The Server key is out of gas | Top up the Server address; each task costs about 0.004–0.005 USDC in gas |
| `The page is not built` | Web assets missing | `npm run build:web` |
