/**
 * Winternitz one-time signatures (WOTS): the digest is cut into digits of base w,
 * and each digit is signed by walking a hash chain that many steps. A checksum over
 * the digits is signed the same way. Larger w means smaller signatures and more hashing.
 */
import { digestOf, equal, prf, randomSeed, sha256 } from "./hash.js";

export type W = 4 | 16 | 256;

export function params(w: number) {
  if (w !== 4 && w !== 16 && w !== 256) throw new Error(`unsupported w: ${w}`);
  const bits = Math.log2(w);
  const len1 = 256 / bits;
  const len2 = Math.floor(Math.log2(len1 * (w - 1)) / bits) + 1;
  return { bits, len1, len2, len: len1 + len2 };
}

/** Walks a hash chain `steps` steps, starting from position `start`. */
export function chain(x: Uint8Array, start: number, steps: number): Uint8Array {
  let out = x;
  for (let i = start; i < start + steps; i++) out = sha256(out, Uint8Array.of(i));
  return out;
}

/** The digest as base-w digits, followed by the checksum digits. */
export function digits(digest: Uint8Array, w: number = 16): number[] {
  const { bits, len1, len2 } = params(w);
  const out: number[] = [];
  for (let i = 0; i < len1; i++) {
    const at = i * bits;
    out.push((digest[at >> 3]! >> (8 - bits - (at & 7))) & (w - 1));
  }
  let checksum = 0;
  for (const d of out) checksum += w - 1 - d;
  for (let i = len2 - 1; i >= 0; i--) out.push(Math.floor(checksum / w ** i) % w);
  return out;
}

export interface WotsKey {
  seed: Uint8Array;
  w: W;
  /** The hash of every chain's end. */
  public: Uint8Array;
}

export function keyFromSeed(seed: Uint8Array, w: W = 16): WotsKey {
  const { len } = params(w);
  const ends = Array.from({ length: len }, (_, i) => chain(prf(seed, "wots", i), 0, w - 1));
  return { seed, w, public: sha256(...ends) };
}

export const generateKey = (w: W = 16): WotsKey => keyFromSeed(randomSeed(), w);

export function signDigest(key: WotsKey, digest: Uint8Array): Uint8Array[] {
  return digits(digest, key.w).map((d, i) => chain(prf(key.seed, "wots", i), 0, d));
}

export const sign = (key: WotsKey, message: Uint8Array | string) => signDigest(key, digestOf(message));

/** The public key a signature leads to. Verifying means comparing this with the real one. */
export function publicFromSignature(digest: Uint8Array, signature: Uint8Array[], w: W = 16): Uint8Array | null {
  const ds = digits(digest, w);
  if (signature.length !== ds.length) return null;
  return sha256(...signature.map((s, i) => chain(s, ds[i]!, w - 1 - ds[i]!)));
}

export function verifyDigest(publicKey: Uint8Array, digest: Uint8Array, signature: Uint8Array[], w: W = 16): boolean {
  const found = publicFromSignature(digest, signature, w);
  return found !== null && equal(found, publicKey);
}

export const verify = (publicKey: Uint8Array, message: Uint8Array | string, signature: Uint8Array[], w: W = 16) => verifyDigest(publicKey, digestOf(message), signature, w);
