# 1. Start the sandbox

You'll start the whole system on your laptop: a local chain, the escrow contract, the server, and a stand-in for GitHub with one open issue.

## Prompt

```text
In this repository, run `make setup`, then start `npm run sandbox` in the
background and keep it running. Show me what it printed. Then read
server/scripts/sandbox.ts and tell me, in five lines or fewer, what is real
here and what is a stand-in.
```

## Under the hood

```bash
make setup          # contract libraries and npm install (once)
npm run sandbox     # leave this running; use a second terminal from now on
```

## You should see

```text
Sandbox is up. Leave this running and use a second terminal.

  Board            http://localhost:8787
  Repository       sandbox/hello (a stand-in for GitHub; nothing is posted anywhere)
  Issue            #1, labelled bounty, not funded yet
  Sponsor wallet   0x90F7…b906  holds 1000 test USDC
  Escrow contract  0xe7f1…0512  on a local chain (http://127.0.0.1:8545)
```

Open the board. One task is sitting on the job board with no money on it yet.

## What you just started

| Piece | Real or stand-in | Code |
| --- | --- | --- |
| The server and its `POST /fund` endpoint | Real | [server/src/app.ts](../server/src/app.ts) |
| The escrow contract | Real, on a local chain | [contracts/src/IssueEscrow.sol](../contracts/src/IssueEscrow.sol) |
| USDC | A mock token with the same signing rules as USDC | [contracts/test/mocks/MockUSDC.sol](../contracts/test/mocks/MockUSDC.sol) |
| GitHub | Stand-in: it sends the server the same signed webhooks GitHub would | [server/sim/world.ts](../server/sim/world.ts) |

## Check

```bash
npm run sandbox -- status
```

Issue 1 is `open`, labelled `bounty`, and the escrow holds `0`.

Next: [ask the price](02-ask-the-price.md).
