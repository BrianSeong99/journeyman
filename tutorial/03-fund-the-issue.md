# 3. Fund the issue

You'll pay the price from step 2. The sponsor signs a USDC authorization, sends the same request again, and the reward ends up locked in the escrow contract.

## Prompt

```text
Fund issue 1 in the Journeyman sandbox with 0.01 USDC using
`npm run sandbox -- fund 1 0.01`. Show me the response. Then open
server/src/client.ts and walk me through payFetch: where it reads the price,
where it refuses to overpay, and what it signs. Finally run
`npm run sandbox -- status` and `npm run sandbox -- comments 1`.
```

## Under the hood

```bash
npm run sandbox -- fund 1 0.01
npm run sandbox -- status
npm run sandbox -- comments 1
```

## You should see

```json
{
  "status": "funded",
  "amount": "0.01",
  "settleTx": "0xaa57…b655",
  "fundTx": "0xdcc7…65c6"
}
```

In `status`, the sponsor is down to `999.99`, the escrow holds `0.01`, and the issue is labelled `funded`. In `comments`, the bot has posted "Funded: 0.01 USDC, locked in escrow" with the transaction.

## Two transactions, and why

`settleTx` is the sponsor's payment arriving at the server's wallet. `fundTx` is the server moving the same amount into escrow.

The client never sends a transaction. It signs an authorization and puts it in the `PAYMENT-SIGNATURE` header, so the sponsor needs no gas:

```ts
// server/src/client.ts
if (BigInt(req.amount) > opts.maxAmount) throw new Error(`price ${req.amount} is above the cap ${opts.maxAmount}`);

const payment = await signPayment(account, req, required.resource);
headers.set(HEADER_SIGNATURE, b64encode(payment));
return doFetch(url, { ...init, headers });
```

`maxAmount` is the spending cap. If you let an agent pay for things, this line is what stops it from paying a price it shouldn't.

In the sandbox the server settles the payment itself. On Arc testnet (step 7) it hands the signed authorization to Circle's x402 facilitator, which settles it for you. The two settlers sit side by side in [server/src/settle](../server/src/settle).

## Check

```bash
npm run sandbox -- status
```

Escrow holds `0.01`. Issue 1 is labelled `funded`.

Next: [get paid on merge](04-get-paid-on-merge.md).
