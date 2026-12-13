# 5. Close without a merge

You'll post a second task, fund it, and then decide not to do it. The sponsor should get every unit back.

## Prompt

```text
In the Journeyman sandbox: open a new issue titled "Second task", fund it
with 0.02 USDC, check status, then close it as not planned and check status
again. Confirm the sponsor's balance returned to what it was before funding.
Then show me the refund function in contracts/src/IssueEscrow.sol and explain
the two different ways a refund can happen.
```

## Under the hood

```bash
npm run sandbox -- issue "Second task"     # prints the issue number, here 3
npm run sandbox -- fund 3 0.02
npm run sandbox -- status
npm run sandbox -- close 3
npm run sandbox -- status
```

## You should see

After `fund`, the escrow holds `0.02`. After `close`, the issue is labelled `refunded`, the escrow is at `0` and the sponsor is back where they started.

## Two ways out

| Who triggers it | When | Needs |
| --- | --- | --- |
| The maintainer closes the issue as "not planned" | Any time before a merge | The attester's signature on a refund |
| The sponsor calls `refund` themselves | After the deadline (seven days by default) | Nothing. No server, no signature. |

The second row matters most. If the server disappears, the sponsor's money is not stuck:

```solidity
// contracts/src/IssueEscrow.sol
if (signature.length == 0) {
    if (msg.sender != b.funder) revert NotFunder();
    if (block.timestamp < b.deadline) revert DeadlineNotReached();
}
```

## Check

`npm run sandbox -- status` shows issue 3 `closed` and `refunded`, and the escrow at `0`.

You've now seen every path money can take. Stop the sandbox with Ctrl+C.

Next: [prepare your repository](06-prepare-your-repository.md).
