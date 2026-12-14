import { expect, it } from "vitest";
import { randomSeed, wots } from "../src/index.js";

it("signs and verifies", () => {
  const key = wots.generateKey();
  const signature = wots.sign(key, "hello");
  expect(signature).toHaveLength(67);
  expect(wots.verify(key.public, "hello", signature)).toBe(true);
  expect(wots.verify(key.public, "hullo", signature)).toBe(false);
});

it("the same seed gives the same key", () => {
  const seed = randomSeed();
  expect(wots.keyFromSeed(seed).public).toEqual(wots.keyFromSeed(seed).public);
});

it("B1: walking the chains forward does not forge a signature", () => {
  const key = wots.generateKey();
  const low = new Uint8Array(32); // every digit is 0
  const high = new Uint8Array(32).fill(0x11); // every digit is 1
  const signature = wots.signDigest(key, low);
  // Anyone can hash each message chain one step further. Only the checksum stops this from being a signature on `high`.
  const forged = signature.map((s, i) => (i < 64 ? wots.chain(s, 0, 1) : s));
  expect(wots.verifyDigest(key.public, high, forged)).toBe(false);
});

it("F3: w = 4 trades size for speed", () => {
  const key = wots.generateKey(4);
  const signature = wots.sign(key, "hello");
  expect(signature).toHaveLength(133);
  expect(wots.verify(key.public, "hello", signature, 4)).toBe(true);
  expect(wots.verify(key.public, "hullo", signature, 4)).toBe(false);
});
