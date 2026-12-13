import { expect, it } from "vitest";
import { merkle, randomSeed } from "../src/index.js";

it("signs and verifies against the root", () => {
  const tree = merkle.createTree(randomSeed(), 3);
  const signature = merkle.sign(tree, "hello");
  expect(signature.path).toHaveLength(3);
  expect(merkle.verify(tree.root, "hello", signature)).toBe(true);
  expect(merkle.verify(tree.root, "hullo", signature)).toBe(false);
});

it("rejects a signature from another tree", () => {
  const [a, b] = [merkle.createTree(randomSeed(), 2), merkle.createTree(randomSeed(), 2)];
  expect(merkle.verify(b.root, "hello", merkle.sign(a, "hello"))).toBe(false);
});

it("B2: every signature uses a fresh one-time key", () => {
  const tree = merkle.createTree(randomSeed(), 2);
  const first = merkle.sign(tree, "one");
  const second = merkle.sign(tree, "two");
  expect(second.index).not.toBe(first.index);
  expect(merkle.verify(tree.root, "two", second)).toBe(true);
});

it("B4: a used-up tree refuses to sign", () => {
  const tree = merkle.createTree(randomSeed(), 1);
  tree.nextIndex = 2;
  expect(() => merkle.sign(tree, "one too many")).toThrow(/exhausted/);
});

it("F2: remaining() counts the signatures left", () => {
  const tree = merkle.createTree(randomSeed(), 2);
  expect(merkle.remaining(tree)).toBe(4);
  tree.nextIndex = 3;
  expect(merkle.remaining(tree)).toBe(1);
});
