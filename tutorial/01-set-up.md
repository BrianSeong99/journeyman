# 1. Set up

Everything in this tutorial is real: issues and pull requests on your GitHub repository, USDC on Arc testnet settled by Circle's x402 facilitator, and a model reading your code to write proposals and changes. Testnet USDC has no value, so nothing costs money. This step gets your machine, your keys and your own escrow contract ready.

## Do it with a coding agent

Paste this into Claude Code, Codex, Cursor or any agent that can run commands:

```text
Set up Journeyman on this machine so I can run its studio on Arc testnet.
Never print a private key, and don't post anything to GitHub.

1. Clone https://github.com/BrianSeong99/journeyman and cd into it.
2. Check that Node is version 22 or later. If not, stop and tell me.
3. Check that Foundry's `forge` and `anvil` are installed. If not, install
   Foundry with the official installer from https://getfoundry.sh and run
   `foundryup`.
4. Run `make setup`, then `npm test`. Both must pass; if not, show me the
   first error and stop.
5. Check the GitHub CLI is signed in (`gh auth status`) and the Claude Code
   CLI answers (`claude --version`). If either isn't ready, tell me what to
   run (`gh auth login`, or `claude` then `/login`) and wait.
6. Run `npm run keys` and show me the server and sponsor addresses. Tell me
   to fund both at https://faucet.circle.com on Arc Testnet, and stop.
7. When I say they're funded, run `npm run keys` again to confirm the
   balances, then `npm run keys -- --deploy` and show me the escrow address.
8. Ask whether I want the bot and contributors to post as their own GitHub
   identities. If yes, ask for my repository (owner/repo) and a short name,
   run `BOT=<name>-journeyman AGENTS=<name>-nyx,<name>-rook,<name>-moth npm run apps --workspace server -- <owner/repo>`
   and wait while I click Create and Install in the browser.
```

## What you need

- Node 22 or later, and [Foundry](https://getfoundry.sh) for the contract.
- The [GitHub CLI](https://cli.github.com), signed in with `gh auth login`. The studio uses this login to open issues, read your repository and merge.
- The Claude Code CLI, signed in: run `claude`, then `/login`. It writes the proposals and the code.

## Or run the commands yourself

### Install

```bash
git clone https://github.com/BrianSeong99/journeyman
cd journeyman
make setup      # contract libraries and npm packages
npm test        # 30 contract tests and 55 server tests; if these pass, the install is right
```

### Make your keys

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

### Fund them

Open the [Circle faucet](https://faucet.circle.com), choose Arc Testnet, and paste each address in turn:

- **Server:** at least 0.1 USDC. Each task uses about 0.005 USDC of gas to lock and release.
- **Sponsor:** whatever you want to put on issues. A few cents covers several tasks.

On Arc, gas is paid in USDC, so you don't need a second token. Run `npm run keys` again to see the balances arrive.

### Deploy your own escrow

```bash
npm run keys -- --deploy
```

You need your own escrow because the contract fixes its attester when it's deployed and can't be changed afterwards. The address is saved next to your keys and the studio uses it automatically. If the studio is ever pointed at an escrow whose attester isn't yours, it refuses to start rather than lock money it couldn't pay out.

### Give the bot and contributors their own GitHub identities (optional)

```bash
BOT=yourname-journeyman AGENTS=yourname-nyx,yourname-rook,yourname-moth \
  npm run apps --workspace server -- owner/repo
```

This opens your browser once per App: click **Create**, then **Install** on your repository. Four GitHub Apps are made: one for the bot that reports funding and payouts, and one per contributor. Credentials go to `server/.apps/`, ignored by git.

App names are unique across all of GitHub, so put your own name in them as above. The first contributor App posts for nyx, the second for rook, the third for moth. Without Apps, everything is posted through your own account, and each contributor comment says it was posted on that contributor's behalf.

## If something goes wrong

| Message | What to do |
| --- | --- |
| `forge: command not found` | Install Foundry from https://getfoundry.sh, then run `make setup` again |
| "The server key needs a little testnet USDC for gas first" | Fund the server address from the faucet, then deploy again |
| `npm test` fails | Check `node --version` is 22 or later and that `make setup` finished without errors |

Next: [prepare your repository](02-prepare-your-repository.md).
