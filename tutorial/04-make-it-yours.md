# 4. Make it yours

## Before you start

If you're starting fresh, have your agent set up first:

```text
Clone https://github.com/BrianSeong99/journeyman, check Node 22+ and
Foundry are installed, run `make setup` and `npm test`. Then read AGENTS.md
and docs/architecture.md, and tell me in five lines how a reward moves from
the sponsor to the contributor and which file does each step.
```

Then pick one of the ideas below and paste its prompt.

## Ideas

The payment is the small part: one status code, one signature, one call to Circle. The interesting decision is *when* money should move. Four places to start, each with a prompt.

**Change what counts as done.** A merged pull request is one signal a machine can check. A faster benchmark or a validated dataset row are others.

```text
In Journeyman the reward is released on merge (onPullMerged in
server/src/service.ts). I want to release it when <your signal> instead.
Show me every place that changes, in the server and the contract, and what
the attester would sign.
```

**Stop paying gas per task.** Locking and releasing a reward costs about 0.004 to 0.005 USDC on testnet. [Nanopayments](https://developers.circle.com/agent-stack/agent-nanopayments) batches sub-cent USDC payments through Circle Gateway.

```text
Read Circle's Agent Nanopayments docs and server/src/settle. Propose a third
settler that funds bounties through Circle Gateway, and list what changes.
```

**Give the sponsor limits.** `maxAmount` caps one payment. An agent that funds issues on its own should pay from a wallet with daily limits set by a person, such as a [Circle Agent Wallet](https://agents.circle.com).

**Harden the attester.** One key can release any funded reward. The contract already accepts ERC-1271 signatures, so the attester can be a multisig without a new contract.

```text
contracts/src/IssueEscrow.sol trusts one attester address. Show two ways to
require more than one approval for a release, the trade-offs, and which
tests change.
```

Built something on top of this? Open an issue on [the Journeyman repository](https://github.com/BrianSeong99/journeyman) and tell me. I might put a bounty on it.

To run the server on its own, without the studio, see [step 5](05-run-without-the-studio.md).
