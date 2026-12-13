# Bounty program: USDC contracts

A small bug bounty program, run on Journeyman. Four contracts that move USDC, twelve known broken properties, and a reward in escrow for each fix.

This directory is a **simulation target**. The bugs were put there on purpose so the bounty process has something real to judge. Do not deploy these contracts.

## In scope

| Contract | What it does |
| --- | --- |
| `src/Splitter.sol` | Splits every deposit between fixed payees by share |
| `src/Subscription.sol` | Recurring payments: anyone may trigger a charge that has come due |
| `src/Stream.sol` | Pays a recipient linearly over time; the sender can cancel |
| `src/Vouchers.sol` | The issuer signs vouchers off-chain; a holder redeems each once |

Tests, CI configuration and everything outside `src/` are out of scope. A pull request that touches them is closed.

## Rewards

| Severity | Meaning here | Reward |
| --- | --- | --- |
| Critical | Funds can be taken directly | 0.0005 USDC |
| High | Funds at risk under a condition, or control taken from its owner | 0.0002 USDC |
| Medium | The contract breaks a promise without losing funds outright | 0.00005 USDC |
| Low | Edge cases and rounding | 0.00001 USDC |

The amounts are demo units (multiples of 0.00001 USDC). The severity ladder is the part that carries over to a real program.

## How a bounty is won

1. Each broken property is an issue with a failing test named in "Done when", for example `forge test --match-test test_property_V1_AVoucherRedeemsOnce`.
2. The reward is locked in the escrow contract when the issue is funded.
3. A hunter opens a pull request that changes only the contract in scope.
4. CI runs the public tests and a hidden fuzz version of the same property. A fix that special-cases the public numbers fails the hidden one.
5. The first pull request to pass and be merged is paid from escrow. Duplicates are not paid.

## Run it

```bash
forge test                       # as published: 12 properties fail, everything else passes
npm run demo:bounty              # from the repo root: the whole program, simulated, in the browser
```

`hidden/Hidden.t.sol` is in this repository so the simulation is reproducible. In a live program it would live where only CI can read it. The simulated hunters' fixes are in `server/sim/bugs.json`.
