# 5. Run it without the studio (optional)

The studio is one way to drive Journeyman. The server also runs on its own: GitHub calls it through a webhook, anyone can fund an issue with one x402 call, and contributors work on GitHub directly. Use this when you want Journeyman running for a repository all the time, not just while you're at the keyboard.

## Do it with a coding agent

```text
Run the Journeyman server on its own for my repository <owner/repo>, on Arc
testnet. Never print a private key.

1. If Journeyman isn't set up yet, do tutorial/01-set-up.md first, including
   `npm run keys -- --deploy`.
2. Copy server/.env.example to server/.env. Fill ESCROW_ADDRESS,
   SERVER_PRIVATE_KEY (deployer_server) and ATTESTER_PRIVATE_KEY (attester)
   from server/.testnet-keys.json without printing them. Set GITHUB_TOKEN
   from `gh auth token` and GITHUB_WEBHOOK_SECRET to a new random string.
3. Run `npm run build:web`, then start `npm run dev:server` in the
   background.
4. Tell me how to expose port 8787 (for example `ngrok http 8787`) and the
   exact webhook settings to add on GitHub. Wait while I add it.
5. Show me the command to fund an issue, and stop.
```

## Or do it yourself

1. Do [step 1](01-set-up.md), including `npm run keys -- --deploy`, and [step 2](02-prepare-your-repository.md).
2. `cp server/.env.example server/.env` and fill in:
    - `ESCROW_ADDRESS`, `SERVER_PRIVATE_KEY` and `ATTESTER_PRIVATE_KEY`, from `server/.testnet-keys.json` (`escrow`, `deployer_server` and `attester`)
    - `GITHUB_TOKEN`, a token with issues and pull request access (`gh auth token` works)
    - `GITHUB_WEBHOOK_SECRET`, any random string
3. Start it:
   ```bash
   npm run build:web && npm run dev:server
   ```
   It checks at startup that your attester matches the escrow.
4. Point a GitHub webhook at `https://<your-host>/webhooks/github`: events Issues, Issue comments and Pull requests; content type JSON; the same secret. `ngrok http 8787` works for trying it.
5. Label an issue `bounty`. The bot checks the task form and comments "Open for funding". Then fund it with the sponsor key:
   ```bash
   cd server
   REQUESTER_PRIVATE_KEY=0x… npm run fund -- owner/repo 12 0.05
   ```
6. A contributor proposes, comments `/claim`, and opens a pull request with `Fixes #12` and `Payout: 0x…`. Merge it and the bot posts the payout.

Set `AUTO_SUBMIT=false` in `.env` if you want contributors to submit the release from their own wallet (`npm run claim -- owner/repo 12`) instead of the server doing it.

## Arc testnet at a glance

| | |
| --- | --- |
| Chain ID | 5042002 |
| RPC | `https://rpc.testnet.arc.io` |
| Explorer | `https://testnet.arcscan.app` |
| USDC (ERC-20 interface, 6 decimals) | `0x3600000000000000000000000000000000000000` |
| Circle's facilitator | `https://api.circle.com/v1/facilitator/x402` |

The facilitator needs no API key for the `exact` scheme on Arc testnet. It does need `payTo` to be the address that signs each request, which is why payments land in the server wallet first; see [architecture](../docs/architecture.md#design-decisions).
