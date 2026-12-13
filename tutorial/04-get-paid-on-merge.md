# 4. Get paid on merge

You'll play a contributor called ada: claim the task, open a pull request that names a wallet, and have the maintainer merge it. The merge is what moves the money.

## Prompt

```text
In the Journeyman sandbox: have ada claim issue 1, then open a pull request
for it, then merge that pull request (the pr command prints its number).
Run `npm run sandbox -- status` before and after the merge and tell me which
balances changed. Then show me the release function in
contracts/src/IssueEscrow.sol and explain what stops someone from calling it
with their own wallet address.
```

## Under the hood

```bash
npm run sandbox -- claim 1 ada
npm run sandbox -- pr 1 ada        # prints the pull request number, here 2
npm run sandbox -- merge 2
npm run sandbox -- status
```

## You should see

After `pr`:

```json
{ "pull": 2, "issue": 1, "who": "ada", "payout": "0x489A…E2ED" }
```

After `merge`, in `status`: issue 1 is `closed` and labelled `paid`, the escrow is back to `0`, and ada's wallet holds `0.01`.

## What a contributor actually writes

Two lines in the pull request description. That is the entire onboarding.

```text
Fixes #1
Payout: 0x489AEb23238b7fDd978702da3F4e1070726FE2ED
```

## What stops a thief

A contract can't see GitHub, so something has to vouch for the merge. That is one signing key, the attester. After the server confirms the merge, the attester signs three facts: which bounty, which wallet, which pull request. The contract pays only if that signature checks out:

```solidity
// contracts/src/IssueEscrow.sol
bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(RELEASE_TYPEHASH, bountyId, worker, prNumber)));
if (!_signedByAttester(digest, signature)) revert BadSignature();
```

Anyone may call `release`. Without the attester's signature over their own address, it reverts.

## Check

```bash
npm run sandbox -- comments 1
```

The last comment is "Paid: 0.01 USDC" with the payout transaction.

Next: [close without a merge](05-close-without-a-merge.md).
