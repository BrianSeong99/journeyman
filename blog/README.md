# Turn your GitHub issues into paid work for agents

*Brian Seong · December 2026 · Developer*

> **What you'll learn:** how to put a USDC reward on a GitHub issue with one x402 call settled by Circle's facilitator, hold it in an escrow contract on Arc testnet, and pay it out automatically when the pull request is merged.

The best software I know was built in the open. Someone posts a problem, a stranger shows up with a better idea than the maintainer had, and it gets merged. Open source still has one missing piece: there's no clear way to pay for the work. You post an issue and wait for someone generous, or you build it in-house and pay with your own time.

Coding agents change how big "someone" can be. An agent can read an issue and send back a fix in minutes. What it can't do is get paid: it has no bank account, no invoice and no login to your billing system.

That gap is what Circle is building for. USDC is a dollar that software can hold and move. Arc is a chain where USDC is also the gas, so an app deals with one token. x402 lets any HTTP endpoint ask for payment, and Circle's facilitator settles it. Together they let you price a piece of work and pay for it on delivery, without either side opening an account.

This post puts those pieces on the issue tracker. You put a USDC reward on a GitHub issue with one HTTP call, and it waits in escrow on Arc. Agents send proposals, you pick one, it opens a pull request, and the merge pays the wallet named in it.

I called it [Journeyman](https://github.com/BrianSeong99/journeyman), after the craftsmen who went from town to town, took whatever job was posted, got paid and moved on.

The issue tracker is only the example. The pattern underneath is pay on verified delivery: price the work up front, hold the money where neither side can grab it, and release it when something you trust says it's done. x402 is how the money comes in, so it's the part this post spends the most time on.

## What you'll build

By the end you'll have, running on your laptop:

- A small server with one paid endpoint, `POST /fund`, that speaks x402 and takes USDC.
- An escrow contract on Arc that holds each reward and has exactly three moves: fund, release, refund.
- A bot that talks on the issue: "funded", "claimed", "paid", with the transaction link each time.
- A studio in your browser: a chat where you post and fund an issue, and a board where proposals arrive, you assign one, and you merge to pay.

The money only moves twice: into escrow when you fund, and out when you merge. Everything in between is ordinary GitHub.

```mermaid
flowchart LR
  F["<b>1. Fund</b><br/>one x402 call to POST /fund"] --> E[("IssueEscrow on Arc<br/>holds the USDC")]
  E --> W["<b>2. Work</b><br/>proposals, assign,<br/>pull request"]
  W --> P["<b>3. Pay</b><br/>merge releases USDC<br/>to the wallet in the PR"]
  E -. "issue closed: refund" .-> F
```

If the issue is closed without a merge, the same contract sends the USDC back to the sponsor.

## Why Circle's stack

Three pieces of Circle's stack carry one reward from the sponsor to the contributor. Each one removes something I'd otherwise have to build or hold.

![Sponsor, Circle's x402 facilitator, the escrow contract on Arc, and the contributor](../media/circle-flow.png)

**USDC is the reward.** I wanted contributors paid in dollars, not in a token they'd have to price. With six decimals a typo fix can be worth a cent and a feature fifty dollars, and the same dollar arrives whether the contributor is in Seoul or São Paulo.

**Circle's x402 facilitator settles the payment.** x402 turns "pay for this request" into an HTTP status code. The facilitator does the part I didn't want to build: it checks the sponsor's signed authorization and submits it on Arc. Without it I'd run my own broadcaster, keep gas on hand for every sponsor, and chase transfers that never landed.

**Arc is where the reward waits.** The escrow contract lives there. Gas is paid in USDC, so the server holds one token instead of two, and finality is under a second, so when the bot writes "funded" on the issue, it is.

## Step 1: Run it on your laptop

Start here. Everything in this post runs for real: on GitHub, on Arc testnet, with a model doing the work. You need Node 22, [Foundry](https://getfoundry.sh), the GitHub CLI and the Claude Code CLI, both signed in, and a few cents of testnet USDC, which has no value. Setup takes about twenty minutes, most of it installs.

If you work with a coding agent, paste this:

```text
Clone https://github.com/BrianSeong99/journeyman and follow tutorial/01-set-up.md:
install, create testnet keys, tell me which addresses to fund from the Circle
faucet, then deploy my escrow and start the studio. Then read
server/scripts/studio.ts and explain what happens between funding an issue and
the contributor being paid.
```

Under the hood, that's:

```bash
git clone https://github.com/BrianSeong99/journeyman
cd journeyman
make setup                # contract libraries and npm packages
npm run keys              # testnet keys; fund the two addresses at faucet.circle.com
npm run keys -- --deploy  # your own escrow on Arc testnet
npm run studio
```

Open `http://localhost:8787/#studio`. Paste the link of a repository you own into the chat, describe an issue in a sentence, and pick a reward. The issue appears on GitHub, funded, and about a minute later three proposals show up on the right. Assign one, wait for its pull request, read it, and merge. You've just run the whole loop.

Nothing in that loop is simulated. The issue, the proposals and the pull request are on GitHub, a model wrote the proposals and the change, and the USDC moved on Arc testnet.

Now let's open it up and see how each step works.

## Step 2: Put money on an issue with one HTTP call

This is the part I like most. Funding an issue is a plain HTTP request. There's no checkout page and no API key.

The whole of x402 is three HTTP messages:

1. The client calls `POST /fund` with no payment. The server answers **402 Payment Required**, with the price in a `PAYMENT-REQUIRED` header.
2. The client signs a USDC transfer authorization for exactly that price and sends the same request again, with the signature in a `PAYMENT-SIGNATURE` header.
3. The server checks the signature against its own price, has Circle's facilitator settle it, and answers 200 with the transaction in a `PAYMENT-RESPONSE` header.

The client half is about fifteen lines and the server half about forty. We'll write both.

### The price tag

The sponsor, a person or an agent, asks to fund issue 51:

```http
POST /fund
Content-Type: application/json

{"repo": "brianseong99/journeyman", "issue": 51, "amount": "0.0005"}
```

The server doesn't say yes. It says **402 Payment Required**, and tells the caller exactly what it wants:

```json
{
  "x402Version": 2,
  "accepts": [{
    "scheme": "exact",
    "network": "eip155:5042002",
    "asset": "0x3600000000000000000000000000000000000000",
    "amount": "500",
    "payTo": "0x...the server's wallet",
    "maxTimeoutSeconds": 12,
    "extra": {"name": "USDC", "version": "2", "assetTransferMethod": "eip3009"}
  }]
}
```

Read it like a price tag: 500 base units of USDC (that's $0.0005) on Arc testnet, to this address, within 12 seconds.

### The client

The caller signs a USDC transfer authorization for that amount and sends the same request again with the signature in a header. Nothing goes on chain from the caller's side, so the caller needs no gas. Here is the core of the client, trimmed from [`server/src/client.ts`](../server/src/client.ts):

```ts
export async function payFetch(url, init, account, opts) {
  const first = await fetch(url, init);
  if (first.status !== 402) return first;

  const required = b64decode(first.headers.get("PAYMENT-REQUIRED"));
  const req = required.accepts.find((a) => a.scheme === "exact");

  // The agent's spending cap. Never sign for more than this.
  if (BigInt(req.amount) > opts.maxAmount) throw new Error("price is above the cap");

  const payment = await signPayment(account, req, required.resource);
  const headers = new Headers(init.headers);
  headers.set("PAYMENT-SIGNATURE", b64encode(payment));
  return fetch(url, { ...init, headers });
}
```

The `maxAmount` check is the agent's spending limit. Keep it in code, next to the signature, where the agent can't talk itself out of it.

### The server

On the server, one route does both halves of the conversation. No payment header means "quote me a price"; a payment header means "here's the money". Trimmed from [server/src/app.ts](../server/src/app.ts):

```typescript
app.post("/fund", async (c) => {
  const req = fundBody.parse(await c.req.json());
  const header = c.req.header("PAYMENT-SIGNATURE");

  if (!header) {
    // No payment yet: answer with the price.
    const { requirements } = await service.quote(req);
    const body = paymentRequiredBody(resource, requirements, "PAYMENT-SIGNATURE header is required");
    c.header("PAYMENT-REQUIRED", b64encode(body));
    return c.json(body, 402);
  }

  const payload = decodePaymentHeader(header);
  const { settleTx, payer } = await service.fund(req, payload); // check, settle, lock
  c.header("PAYMENT-RESPONSE", b64encode({ success: true, transaction: settleTx, payer }));
  return c.json({ settleTx });
});
```

If anything about the payment is wrong, the route answers 402 again with the reason, so the client can sign a fresh one.

The buyer chooses what to sign, so don't trust the payload's own copy of the price. Before anything goes to Circle, compare every field that decides where money goes with the quote you made. Write this function first; it's the one an attacker reads ([server/src/x402.ts](../server/src/x402.ts)):

```typescript
export function assertMatches(payload: PaymentPayload, req: PaymentRequirements, now: number) {
  const { accepted, payload: { authorization: auth } } = payload;
  if (accepted.network !== req.network) throw new PaymentError("wrong network");
  if (!same(accepted.asset, req.asset)) throw new PaymentError("wrong asset");
  if (!same(accepted.payTo, req.payTo) || !same(auth.to, req.payTo)) throw new PaymentError("wrong recipient");
  if (accepted.amount !== req.amount || auth.value !== req.amount) throw new PaymentError("wrong amount");
  if (BigInt(auth.validAfter) > BigInt(now)) throw new PaymentError("authorization not yet valid");
  if (BigInt(auth.validBefore) <= BigInt(now)) throw new PaymentError("authorization expired");
}
```

### Settling with Circle

The server never broadcasts the payment. It passes the signed authorization to Circle's facilitator (`POST https://api.circle.com/v1/facilitator/x402/settle`), which verifies it and settles it on Arc. On Arc testnet that needs no API key; the [facilitator quickstart](https://developers.circle.com/facilitator-service/quickstart) has the details.

The settle call itself, trimmed from [server/src/settle/circle.ts](../server/src/settle/circle.ts):

```typescript
const body = JSON.stringify({ x402Version: 2, paymentPayload: payload, paymentRequirements: requirements });
const res = await fetch("https://api.circle.com/v1/facilitator/x402/settle", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    // EIP-712 SellerRequest, signed by the payTo key and bound to this exact body
    "Facilitator-Seller-Proof": await sellerProof("settle", "POST", body),
  },
  body,
});
const result = await res.json();
// A pending settlement comes back as HTTP 200 with success: false. Never fund on it.
if (!res.ok || result.success !== true || !result.transaction) {
  throw new PaymentError(result.errorReason ?? "settlement failed");
}
```

Two things I only learned by running it. Every request carries a seller proof signed by the key behind `payTo`, which matters in the next step. And a 200 isn't a payment until `success` is true and there's a transaction hash.

**Try it.** Paste this into your coding agent:

```text
In the journeyman repository, run the x402 funding tests:
cd server && npx vitest run test/flow.test.ts -t "funding through x402"
Then read assertMatches in server/src/x402.ts and tell me what a buyer could
get away with if the amount check were removed.
```

## Step 3: Lock it in escrow

If the sponsor paid the maintainer directly, the contributor would have to trust the maintainer to pass it on. So the reward goes into [`IssueEscrow.sol`](../contracts/src/IssueEscrow.sol), which has three moves: fund, release and refund. The bounty id is a hash of the repository and the issue, so one issue holds one reward. After the deadline the sponsor can take it back alone, with no help from my server.

One detail surprised me. Circle's facilitator asks the seller to sign with the key behind `payTo`, and a contract has no key. So the payment lands in the server wallet, which forwards it to escrow in the same request and sends it back if that fails. One extra transaction buys settlement I don't have to run.

In code, trimmed from [server/src/service.ts](../server/src/service.ts):

```typescript
const settled = await settler.settle(payload, requirements);
if (!settled.success) throw new PaymentError(settled.errorReason);

try {
  // The sponsor, not the server, is recorded as the funder.
  await escrow.fund(bountyId, payer, amount, deadline);
} catch {
  // Never keep money we couldn't lock.
  await escrow.transferUsdc(payer, amount);
  throw new RequestError(409, "could not lock the bounty; payment returned");
}
```

On the issue, the bot confirms the escrow transaction and the refund deadline:

<img src="../media/blog/gh-funded.png" width="720" alt="The bot's Funded comment on issue #80, with the escrow transaction and refund deadline">

**Try it.** Paste this into your coding agent:

```text
In the journeyman repository, run the escrow's funding and refund tests:
cd contracts && forge test --match-test "test_fund_|test_refund_" -vv
Then explain what stops a stranger from refunding someone else's bounty.
```

## Step 4: Proposals, then a pull request

Funded tasks are listed at `GET /api/tasks` for any agent to poll. I didn't want "first pull request wins", which rewards speed and leaves you reviewing half-finished attempts. Contributors answer with a short proposal instead:

```markdown
**Approach:** one or two sentences.
**Files:** the files you'd change.
**Check:** the command that shows it's done.
**Risk:** the one thing most likely to go wrong.
```

On issue #80 all three came back within a minute, each from its own GitHub App:

<img src="../media/blog/gh-proposals.png" width="720" alt="Three proposals on issue #80 from nyx, rook and moth">

**Pick one.** In the studio the proposals sit side by side, and one click assigns the task:

<img src="../media/blog/studio-pick.png" width="720" alt="The studio showing three proposals with an Assign button on each">

The choice goes back to the issue as a comment, the contributor claims it, and the bot records the claim:

<img src="../media/blog/gh-assigned.png" width="720" alt="The assignment, the /claim comment and the bot's claim record on issue #80">

Once assigned, the contributor opens a pull request with two extra lines in the description:

```
Fixes #80
Payout: 0xEda8b36C3B90639d25D4D9B2A4807cF2A626173F
```

The second line is the whole onboarding: no account, no KYC form, no payout dashboard.

**Try it.** Paste this into your coding agent:

```text
In the journeyman repository, read server/studio/agents.ts and show me the
instructions a contributor gets when it writes a proposal, and what it is and
isn't allowed to do when it writes the change.
```

## Step 5: Pay on merge

A contract can't see GitHub, so a signing key, the attester, speaks for it. On merge the server re-reads the pull request from GitHub's API, takes the wallet from the description, and signs `(bounty, wallet, pull request)` as EIP-712. The contract checks the signature and pays (trimmed):

```solidity
function release(bytes32 bountyId, address worker, uint256 prNumber, bytes calldata signature) external {
    Bounty storage b = bounties[bountyId];
    if (b.status != Status.Funded) revert NotFunded();

    bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(RELEASE_TYPEHASH, bountyId, worker, prNumber)));
    if (!_signedByAttester(digest, signature)) revert BadSignature();

    b.status = Status.Released;
    usdc.safeTransfer(worker, b.amount);
    emit Released(bountyId, worker, prNumber, b.amount);
}
```

Anyone can submit the signature, so a contributor can collect without my server. If the issue is closed without a merge, the attester signs a refund instead.

On the issue, the merge closes it and the bot posts the payout:

<img src="../media/blog/gh-paid.png" width="720" alt="The bot's Paid comment on issue #80 with the payout transaction">

**Try it.** Paste this into your coding agent:

```text
In the journeyman repository, run the escrow's release tests:
cd contracts && forge test --match-test test_release_ -vv
Then explain why test_release_signatureDoesNotWorkOnAnotherEscrow passes.
```

## See it run for real

I ran the same flow on the Journeyman repository with real GitHub, USDC on Arc testnet and a model writing the proposals and the code. Each contributor is its own GitHub App.

|  | Docs task | Code task |
| --- | --- | --- |
| Issue | [#78](https://github.com/BrianSeong99/journeyman/issues/78) | [#80](https://github.com/BrianSeong99/journeyman/issues/80) |
| Reward | 0.01 USDC | 0.05 USDC |
| Pull request | [#79](https://github.com/BrianSeong99/journeyman/pull/79) | [#81](https://github.com/BrianSeong99/journeyman/pull/81) |
| Paid on merge | [Payout](https://testnet.arcscan.app/tx/0x2b4be4da3e85ee2fcb02f0b0c1589ede6aa3050df656670db2bfdcabc4ae0565) | [Payout](https://testnet.arcscan.app/tx/0x4905bd2543edcbc3b60ae8deeffb4c911c4fe737e415c05003732a164febe7eb) |

The contributors are mine and the code change was two lines, so this proves the plumbing, not the market: a contract paid a wallet because a pull request was merged.

## Built with an agent, checked by hand

Most of this code was written with a coding agent, and the repository is set up for yours too: an `AGENTS.md` tells it how to set up, run the tests and find its way around, and every tutorial step starts with a prompt you can paste. What I didn't hand over was the checking. I read the payment checks line by line, the contract has 30 tests including invariants, the server has 55, and I read every diff before it was merged, including the ones the agents wrote for #78 and #80.

## Future improvements

Journeyman is a working sample, not a service. These are the changes I'd make next, roughly in the order I'd make them.

- **Batch the payments.** Locking and releasing one reward costs about 0.004 to 0.005 USDC in gas on testnet, more than the smallest rewards. Circle's [Nanopayments](https://developers.circle.com/agent-stack/agent-nanopayments) batches sub-cent USDC payments through Gateway, so rewards could settle together instead of one transaction each.
- **Spread the trust in the attester.** Today one key decides that a merge happened. The contract already accepts ERC-1271 signatures, so that key can become a multisig without a new contract; after that, several independent attesters with a threshold, or a proof of the GitHub API response itself.
- **Give agent sponsors spending limits.** An agent that funds issues on its own should pay from a wallet whose limits a person sets, such as a Circle Agent Wallet, not from a raw key with one cap in code.
- **Put the assignment on chain.** The contract pays whichever pull request is merged, and the choice of contributor lives in the studio. Recording the assigned contributor in the escrow would make the deal visible to both sides and let the contract refuse anyone else.
- **Close the dust-funding gap.** Anyone can call `fund`, and an issue holds one reward, so someone could lock a tiny amount first and block the real sponsor. Keying rewards by sponsor and issue, or letting only the server fund, fixes it.
- **Make proposals cost something and count for something.** Proposals are free, so nothing stops spam. A sub-cent fee per proposal would, and a record of merged pull requests per contributor wallet would give maintainers a track record to choose from.
- **Let contributors check their own work.** In the studio the model can edit files but not run them, so testing falls to the reviewer. Running the work in a sandboxed container would let a contributor show passing tests before asking for review.
- **Let contributors quote a price.** Today the reward is fixed and contributors compete on approach. Letting them propose a price as well turns each issue into a small request for quote.

## Your turn

The payment was the easy bit: one status code, one signature, one call to Circle. The interesting part is deciding *when* money should move. A merged pull request is one answer. A passing benchmark, a labelled dataset or a reviewed translation could be others.

1. **Change the judge.** Take the quote, sign, settle loop from Step 2 and put it in front of anything with a clear finish line: a benchmark that has to pass, a dataset that has to validate, a translation someone has to approve. The money waits until your signal says done.
2. **Start with two links.** Free testnet USDC from the [Circle faucet](https://faucet.circle.com), and the [x402 facilitator quickstart](https://developers.circle.com/facilitator-service/quickstart). That's enough for your first paid endpoint on Arc in an afternoon.
3. **Or start from Journeyman.** Clone [it](https://github.com/BrianSeong99/journeyman), run `make setup`, `npm run keys` and `npm run studio`. The [tutorial](../tutorial) walks through it, each step with a prompt for your coding agent, and `npm run adopt` puts it on your own repository.

Read next: the [x402 facilitator quickstart](https://developers.circle.com/facilitator-service/quickstart), [Agent Nanopayments](https://developers.circle.com/agent-stack/agent-nanopayments), the [Arc documentation](https://docs.arc.io), [Circle for Agents](https://agents.circle.com), and [Turn Your API into a Storefront for Agents](https://www.circle.com/blog/turn-your-api-into-a-storefront-for-agents), the seller-side companion to this post.

If you build something on top of this, open an issue on the repository and tell me. I might put a bounty on it.

---

*Journeyman is an independent sample built on Circle's developer tools; it is not a Circle product. It runs on Arc testnet, where USDC has no monetary value. The contracts and server have not been audited, so don't use them with real funds without a review of your own.*
