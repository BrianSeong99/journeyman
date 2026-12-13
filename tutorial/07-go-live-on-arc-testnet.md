# 7. Go live on Arc testnet

You'll deploy your own escrow contract to Arc testnet, run the server against your real repository, and let Circle's x402 facilitator settle the payments. Testnet USDC is free and has no value, so this is the place to make mistakes.

Three things here only you can do: get USDC from the faucet, expose the server to the internet, and add the webhook to your repository. The prompt tells the agent to stop and ask at each one.

## Prompt

```text
Help me run Journeyman on Arc testnet for my repository <owner/repo>,
following docs/run-on-testnet.md. Work in this order and stop where I say:

1. Create three fresh keys with `cast wallet new`: server, attester, sponsor.
   Never reuse a key that has held real funds. Write them only to
   server/.env (copy server/.env.example first) as SERVER_PRIVATE_KEY,
   ATTESTER_PRIVATE_KEY and REQUESTER_PRIVATE_KEY. Never print a private key
   back to me and never commit server/.env.
2. Show me the server and sponsor ADDRESSES and stop. I will fund both with
   testnet USDC from https://faucet.circle.com (network: Arc Testnet).
3. When I say they're funded, deploy the escrow with `make deploy-arc` and
   put the deployed address in server/.env as ESCROW_ADDRESS.
4. Ask me for a GitHub token with issues and pull requests write access to
   <owner/repo>, and set GITHUB_TOKEN and a random GITHUB_WEBHOOK_SECRET.
5. Build the board and start the server, then stop and tell me what to do
   about the webhook.
```

## Under the hood

Keys, one per role:

```bash
cast wallet new      # run three times: server, attester, sponsor
```

| Key | Holds funds? | What it does |
| --- | --- | --- |
| Server | A little USDC, for gas | Receives each x402 payment and forwards it into escrow |
| Attester | No | Only signs "this pull request was merged" |
| Sponsor | The rewards | Signs payments. Never sends a transaction, so it needs no gas |

Fund the server and sponsor addresses at [faucet.circle.com](https://faucet.circle.com), choosing Arc Testnet. On Arc, gas is paid in USDC, so there's no second token to find.

Deploy the escrow:

```bash
export ARC_RPC_URL=https://rpc.testnet.arc.io
export USDC_ADDRESS=0x3600000000000000000000000000000000000000
export ATTESTER_ADDRESS=0x…           # the attester's address, not its key
export DEPLOYER_PRIVATE_KEY=0x…       # the server key is fine
make deploy-arc
```

Configure and start the server:

```bash
cp server/.env.example server/.env    # fill in ESCROW_ADDRESS, the keys, GITHUB_TOKEN, GITHUB_WEBHOOK_SECRET
                                      # add REQUESTER_PRIVATE_KEY=0x… for the sponsor
npm run build:web
npm run dev:server
```

`server/.env.example` already points at Arc testnet and at Circle's facilitator (`SETTLER=circle`). The facilitator needs no API key for this payment scheme on Arc testnet.

Give GitHub a way to reach the server. For a trial, a tunnel is enough:

```bash
ngrok http 8787
```

Set `PUBLIC_URL` in `server/.env` to the tunnel's https address and restart the server. Then add the webhook in your repository's **Settings → Webhooks**:

| Field | Value |
| --- | --- |
| Payload URL | `https://<your-host>/webhooks/github` |
| Content type | `application/json` |
| Secret | The same value as `GITHUB_WEBHOOK_SECRET` |
| Events | Issues, Issue comments, Pull requests |

## You should see

The server prints `journeyman server on :8787  settler=circle  github=live`, and `https://<your-host>/` shows an empty board. On GitHub, the webhook's "Recent Deliveries" shows a green tick for the first ping.

## Why the payment goes to the server wallet first

Circle's facilitator asks the seller to prove it controls the `payTo` address by signing with that address's key. A contract can't sign, so the payment lands in the server wallet and is forwarded into escrow in a second transaction. More in [the architecture notes](../docs/architecture.md).

## Check

```bash
curl -s https://<your-host>/health
```

returns `{"ok":true}`, and your escrow address shows up on [testnet.arcscan.app](https://testnet.arcscan.app).

Next: [post your first paid task](08-post-your-first-paid-task.md).
