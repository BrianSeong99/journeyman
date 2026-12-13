/**
 * A many-time signature from one-time keys: 2^height WOTS keys are the leaves of a
 * Merkle tree and the root is the public key. Each signature uses the next unused
 * leaf and carries the path that proves the leaf belongs to the tree.
 */
import { digestOf, equal, prf, sha256 } from "./hash.js";
import * as wots from "./wots.js";

export interface Tree {
  seed: Uint8Array;
  height: number;
  /** nodes[0] are the hashed leaves; the last level holds the root alone. */
  nodes: Uint8Array[][];
  root: Uint8Array;
  /** The next unused leaf. Each leaf signs once. */
  nextIndex: number;
}

export interface TreeSignature {
  index: number;
  signature: Uint8Array[];
  path: Uint8Array[];
}

const leafKey = (seed: Uint8Array, index: number) => wots.keyFromSeed(prf(seed, "leaf", index));

export function createTree(seed: Uint8Array, height: number): Tree {
  const nodes: Uint8Array[][] = [Array.from({ length: 1 << height }, (_, i) => sha256(leafKey(seed, i).public))];
  for (let h = 0; h < height; h++) {
    const below = nodes[h]!;
    nodes.push(Array.from({ length: below.length / 2 }, (_, i) => sha256(below[2 * i]!, below[2 * i + 1]!)));
  }
  return { seed, height, nodes, root: nodes[height]![0]!, nextIndex: 0 };
}

export function sign(tree: Tree, message: Uint8Array | string): TreeSignature {
  if (tree.nextIndex >= tree.nodes[0]!.length) throw new Error("tree exhausted: every one-time key has been used");
  const index = tree.nextIndex;
  tree.nextIndex++;
  const path = Array.from({ length: tree.height }, (_, h) => tree.nodes[h]![(index >> h) ^ 1]!);
  return { index, signature: wots.sign(leafKey(tree.seed, index), message), path };
}

export function verify(root: Uint8Array, message: Uint8Array | string, sig: TreeSignature): boolean {
  const leaf = wots.publicFromSignature(digestOf(message), sig.signature);
  if (!leaf) return false;
  let node = sha256(leaf);
  let index = sig.index;
  for (const sibling of sig.path) {
    node = index & 1 ? sha256(sibling, node) : sha256(node, sibling);
    index >>= 1;
  }
  return index === 0 && equal(node, root);
}

/** How many signatures the tree has left. */
export const remaining = (tree: Tree) => tree.nodes[0]!.length - tree.nextIndex;
