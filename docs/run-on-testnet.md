# Run it on Arc testnet

Your own escrow and server, a real repository, and payments settled by Circle's facilitator. Do [step 1 of the tutorial](../tutorial/01-set-up.md) first; this guide assumes you have seen the flow.

1. Make two fresh keys: one for the server wallet (`payTo`), one for the attester. Fund the server wallet with testnet USDC from [faucet.circle.com](https://faucet.circle.com) for gas.
2. Deploy the escrow:
   ```bash
   export ARC_RPC_URL=https://rpc.testnet.arc.io
   export USDC_ADDRESS=0x3600000000000000000000000000000000000000
   export ATTESTER_ADDRESS=0x…          # address of the attester key
   export DEPLOYER_PRIVATE_KEY=0x…
   make deploy-arc
   ```
3. `cp server/.env.example server/.env` and fill in `ESCROW_ADDRESS`, the two keys, a GitHub token with issues and pull request access, and a webhook secret.
4. `npm run build:web && npm run dev:server`
5. Point a GitHub webhook at `https://<your-host>/webhooks/github` (events: Issues, Pull requests; content type JSON; same secret). `ngrok http 8787` works for a demo.
6. Label an issue `bounty`, then fund it:
   ```bash
   cd server
   REQUESTER_PRIVATE_KEY=0x… npm run fund -- owner/repo 12 10
   ```
7. Open a pull request with `Fixes #12` and `Payout: 0x…`, merge it, and watch the bot post the payout.

Set `AUTO_SUBMIT=false` if you want the worker to claim with its own wallet (`npm run claim -- owner/repo 12`) instead of the server submitting the release.

## Create the labels

```bash
cd server
GITHUB_TOKEN=… npm run labels -- owner/repo
```

## Addresses

| | |
| --- | --- |
| Arc testnet chain ID | 5042002 |
| RPC | `https://rpc.testnet.arc.io` |
| Explorer | `https://testnet.arcscan.app` |
| USDC (ERC-20 interface, 6 decimals) | `0x3600000000000000000000000000000000000000` |
| Circle facilitator | `https://api.circle.com/v1/facilitator/x402` |

The facilitator needs no API key for the `exact` scheme on Arc testnet. It does need `payTo` to be the address that signs each request, which is why payments land in the server wallet first. See [architecture](architecture.md#design-decisions-and-trade-offs).
