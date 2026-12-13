/**
 * Lamport one-time signatures: one pair of secrets per bit of the message digest.
 * The signature reveals one secret from each pair. A key must sign only once.
 */
import { digestOf, equal, prf, randomSeed, sha256 } from "./hash.js";

export const BITS = 256;

export interface LamportKey {
  /** secret[bit][position] */
  secret: Uint8Array[][];
  /** public[bit][position] is the hash of the matching secret */
  public: Uint8Array[][];
}

/** The same seed always gives the same key, so a key can be backed up as 32 bytes. */
export function keyFromSeed(seed: Uint8Array): LamportKey {
  const secret = [0, 1].map((bit) => Array.from({ length: BITS }, (_, i) => prf(seed, `lamport${bit}`, i)));
  return { secret, public: secret.map((row) => row.map((s) => sha256(s))) };
}

export const generateKey = (): LamportKey => keyFromSeed(randomSeed());

const bitAt = (digest: Uint8Array, i: number) => (digest[i >> 3]! >> (7 - (i & 7))) & 1;

export function sign(key: LamportKey, message: Uint8Array | string): Uint8Array[] {
  const digest = digestOf(message);
  return Array.from({ length: BITS }, (_, i) => key.secret[bitAt(digest, i)]![i]!);
}

export function verify(publicKey: Uint8Array[][], message: Uint8Array | string, signature: Uint8Array[]): boolean {
  const digest = digestOf(message);
  if (signature.length !== BITS) return false;
  for (let i = 0; i < signature.length; i++) {
    if (!equal(sha256(signature[i]!), publicKey[bitAt(digest, i)]![i]!)) return false;
  }
  return true;
}
