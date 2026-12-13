# Make it yours

You've seen the whole loop: a price over HTTP, USDC held by a contract, and a merge that releases it. The payment turned out to be the small part. One status code, one signature, one call to Circle. The interesting decision is *when* the money should move.

Here are four directions, each with a prompt to start from.

## Change what counts as "done"

A merged pull request is one signal a machine can verify. There are others: a benchmark that got faster, a dataset row that passed validation, a deployment that stayed healthy for a day.

```text
In Journeyman, the reward is released when a pull request is merged
(onPullMerged in server/src/service.ts). I want to release it when
<your signal> instead. Show me every place that would change, in the server
and in the contract, and what the attester would sign.
```

## Stop paying gas per task

In this sample the server spends more on gas than a small reward is worth. Circle's [Nanopayments](https://developers.circle.com/agent-stack/agent-nanopayments) batch sub-cent USDC payments through Circle Gateway so each one doesn't pay gas on its own.

```text
Read Circle's Agent Nanopayments documentation and server/src/settle in this
repository. Propose how a third settler could fund bounties through Circle
Gateway instead of one transaction per payment. List what changes and what
stays the same.
```

## Give the sponsor guardrails

`maxAmount` caps a single payment. An agent that funds issues on its own should also have daily and monthly limits that a person sets. [Circle's agent tooling](https://agents.circle.com) provides wallets with spending rules.

```text
The sponsor in server/scripts/fund.ts signs with a raw private key and one
cap, MAX_USDC. Describe how to replace it with a wallet that enforces
spending limits outside this code, and what the script would no longer need
to hold.
```

## Harden the attester

Today one key can release any funded reward. Before real money, that should be a multisig or a key in an HSM.

```text
In contracts/src/IssueEscrow.sol the attester is a single address. Show me
two ways to require more than one approval for a release, the trade-offs of
each, and which tests in contracts/test would need to change.
```

## Tell me what you build

Open an issue on [the Journeyman repository](https://github.com/BrianSeong99/journeyman) with what you made. I might put a bounty on it.

## Read next

- [Circle's x402 facilitator quickstart](https://developers.circle.com/facilitator-service/quickstart)
- [Turn Your API into a Storefront for Agents](https://www.circle.com/blog/turn-your-api-into-a-storefront-for-agents), the seller-side counterpart to this tutorial
- [Architecture](../docs/architecture.md) and [task life cycle](../docs/task-lifecycle.md) in this repository
