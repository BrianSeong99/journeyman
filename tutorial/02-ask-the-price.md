# 2. Ask the price

You'll call the funding endpoint with no payment and read what comes back. This is the whole idea of x402: the server answers with a price instead of an error page.

## Prompt

```text
The Journeyman sandbox is running on localhost:8787. Send a POST to /fund
asking to put 0.01 USDC on issue 1 of sandbox/hello, with no payment header.
Show me the status code and decode the PAYMENT-REQUIRED response header from
base64. Explain each field of the first entry in `accepts` in one line each.
```

## Under the hood

```bash
curl -i -X POST http://localhost:8787/fund \
  -H 'content-type: application/json' \
  -d '{"repo":"sandbox/hello","issue":1,"amount":"0.01"}'
```

Or, with the header decoded for you:

```bash
npm run sandbox -- price 1 0.01
```

## You should see

```text
POST /fund  →  402 Payment Required
```

```json
{
  "x402Version": 2,
  "accepts": [{
    "scheme": "exact",
    "network": "eip155:31337",
    "amount": "10000",
    "asset": "0x5fbd…0aa3",
    "payTo": "0x7099…79C8",
    "maxTimeoutSeconds": 300,
    "extra": { "name": "USDC", "version": "2", "assetTransferMethod": "eip3009" }
  }]
}
```

## Read it like a price tag

| Field | Meaning |
| --- | --- |
| `scheme: exact` | Pay exactly this amount, no more, no less. |
| `network` | Which chain. `eip155:31337` is the local chain; on Arc testnet it is `eip155:5042002`. |
| `amount` | In USDC's smallest unit. USDC has six decimals, so `10000` is 0.01 USDC. |
| `asset` | The USDC contract. |
| `payTo` | Who receives the payment: the server's wallet. |
| `maxTimeoutSeconds` | How long the signed payment stays valid. |
| `extra` | What the payer needs in order to sign a USDC transfer authorization (EIP-3009). |

The server builds this answer in `quote()` in [server/src/service.ts](../server/src/service.ts) and sends it from the `/fund` route in [server/src/app.ts](../server/src/app.ts).

## Check

The status code is `402`, and nothing has moved: `npm run sandbox -- status` still shows the escrow at `0`.

Next: [fund the issue](03-fund-the-issue.md).
