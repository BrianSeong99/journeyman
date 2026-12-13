# 3. Go live on Arc testnet

Same studio, now with real issues and pull requests on your repository, testnet USDC on Arc settled by Circle's x402 facilitator, and a model writing the proposals and the change.

You need the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`) and the Claude Code CLI signed in (`claude`, then `/login`).

## 1. Keys and your own escrow

```bash
npm run keys
```

This creates three testnet keys in `server/.testnet-keys.json` (ignored by git, never printed) and shows their addresses:

| Key | Holds | Does |
| --- | --- | --- |
| Server | A little USDC for gas | Receives each x402 payment and forwards it into escrow |
| Sponsor | The rewards | Signs payments; needs no gas |
| Attester | Nothing | Signs "this pull request was merged" |

Send testnet USDC to the server and sponsor addresses from the [Circle faucet](https://faucet.circle.com) (network: Arc Testnet). On Arc, gas is paid in USDC, so there's no second token. Then deploy an escrow that trusts your attester:

```bash
npm run keys -- --deploy
```

## 2. Separate identities (optional)

```bash
npm run apps --workspace server -- owner/repo
```

This walks you through creating GitHub Apps for the bot and three contributors, so each posts as itself. Without them, everything is posted through your account and each comment says so.

## 3. Start it

```bash
npm run studio -- --live
```

Paste an issue link from your repository, or the repository link and a sentence to open a new issue. The studio only takes issues written by the repository's owner or collaborators.

What the model may do: read files to write a proposal; read and edit files in a temporary clone to do the work. It can't run commands, and a change to `.github/` is refused. The studio commits and opens the pull request. You read the diff and merge, in the studio or on GitHub, and the merge releases the reward.

## Prompt

```text
Help me run the Journeyman studio in live mode for <owner/repo>. Run
`npm run keys`, show me the two addresses to fund, and stop. When I say
they're funded, run `npm run keys -- --deploy`, then start
`npm run studio -- --live` in the background and tell me the URL.
Never print a private key.
```

To run the server on its own behind a GitHub webhook instead of the studio, see [self-host on Arc testnet](../docs/run-on-testnet.md).

Next: [make it yours](04-make-it-yours.md).
