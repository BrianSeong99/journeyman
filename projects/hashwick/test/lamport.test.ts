import { expect, it } from "vitest";
import { lamport, randomSeed } from "../src/index.js";

it("signs and verifies", () => {
  const key = lamport.generateKey();
  const signature = lamport.sign(key, "hello");
  expect(lamport.verify(key.public, "hello", signature)).toBe(true);
  expect(lamport.verify(key.public, "hullo", signature)).toBe(false);
});

it("rejects a signature made with another key", () => {
  const [a, b] = [lamport.generateKey(), lamport.generateKey()];
  expect(lamport.verify(b.public, "hello", lamport.sign(a, "hello"))).toBe(false);
});

it("B3: an empty signature never verifies", () => {
  const key = lamport.generateKey();
  expect(lamport.verify(key.public, "hello", [])).toBe(false);
});

it("F1: keyFromSeed gives the same key for the same seed", () => {
  const seed = randomSeed();
  const [a, b] = [lamport.keyFromSeed(seed), lamport.keyFromSeed(seed)];
  expect(a.public).toEqual(b.public);
  expect(lamport.verify(b.public, "hello", lamport.sign(a, "hello"))).toBe(true);
  expect(lamport.keyFromSeed(randomSeed()).public).not.toEqual(a.public);
});
