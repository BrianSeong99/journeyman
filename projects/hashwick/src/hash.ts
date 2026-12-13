import { createHash, randomBytes } from "node:crypto";

/** Every hash, secret and node in this library is 32 bytes. */
export const N = 32;

export function sha256(...parts: Uint8Array[]): Uint8Array {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return new Uint8Array(h.digest());
}

export const utf8 = (text: string) => new TextEncoder().encode(text);
export const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
export const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
export const randomSeed = () => new Uint8Array(randomBytes(N));
export const digestOf = (message: Uint8Array | string) => sha256(typeof message === "string" ? utf8(message) : message);

/** Derives the secret for one position from a seed, so a whole key fits in 32 bytes. */
export function prf(seed: Uint8Array, label: string, index: number): Uint8Array {
  const i = new Uint8Array(4);
  new DataView(i.buffer).setUint32(0, index);
  return sha256(seed, utf8(label), i);
}
