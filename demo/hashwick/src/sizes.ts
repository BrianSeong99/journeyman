import { N } from "./hash.js";
import { BITS } from "./lamport.js";

/** Number of hash chains in a WOTS signature for base w: message digits plus checksum digits. */
function chains(w: number): number {
  const bits = Math.log2(w);
  const len1 = 256 / bits;
  return len1 + Math.floor(Math.log2(len1 * (w - 1)) / bits) + 1;
}

/** Signature size in bytes, for the trade-off table in the README. */
export function signatureBytes(scheme: "lamport" | "wots" | "merkle", options: { w?: number; height?: number } = {}): number {
  if (scheme === "lamport") return BITS * N;
  const wots = chains(options.w ?? 16) * N;
  return scheme === "wots" ? wots : wots + (options.height ?? 0) * N + 4;
}
