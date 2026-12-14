# Hashwick

Hash-based signatures in a few hundred lines of TypeScript: Lamport, Winternitz (WOTS) and a Merkle tree on top. Their security rests only on SHA-256, which is why schemes like these are the conservative choice against quantum computers.

**This project is a demo target.** It exists so Journeyman's task board has real, checkable work to pay for. This copy is the live one: its open tasks are real issues on this repository, and pull requests against this folder are judged by `ci/judge.mjs` and paid on merge. `demo/hashwick-start` is the untouched starting point the offline simulation uses. It is not audited; read the [security notes](docs/security-notes.md) before borrowing anything.

## Quickstart

```ts
import { wots } from "hashwick";

const key = wots.generateKey();
const signature = wots.sign(key, "pay 5 USDC to alice");

if (!wots.verify(key.public, "pay 5 USDC to alice", signature)) throw new Error("should verify");
if (wots.verify(key.public, "pay 500 USDC to mallory", signature)) throw new Error("should not verify");
```

A one-time key signs once. To sign many times, use a Merkle tree of one-time keys:

```ts
import { merkle, randomSeed } from "hashwick";

const wallet = merkle.createTree(randomSeed(), 4); // 16 signatures
const signature = merkle.sign(wallet, "first payment");

if (!merkle.verify(wallet.root, "first payment", signature)) throw new Error("should verify");
```

## Sizes

The price of resting on hashes alone is size. For comparison, an ECDSA signature is 64 bytes.

| Scheme | Signature bytes |
| --- | --- |
| Lamport | 8,192 |
| WOTS, w = 4 | 4,256 |
| WOTS, w = 16 | 2,144 |
| WOTS, w = 256 | 1,088 |
| Merkle, height 10, w = 16 | 2,468 |

## Layout

- `src/lamport.ts`, `src/wots.ts`, `src/merkle.ts`: the three schemes
- `examples/`: runnable scripts
- `test/`: the public tests; every open task names one of them
- [CONTRIBUTING](../../CONTRIBUTING.md): how tasks, claims and payment work
