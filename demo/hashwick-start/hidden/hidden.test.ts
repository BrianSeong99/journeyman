// The same tasks, checked on inputs the public tests do not use.
// In a live project this file is kept where only CI can read it, so work that
// special-cases the public tests does not pass. It is here so the demo can be rerun.
import { randomBytes, randomInt } from "node:crypto";
import { expect, it } from "vitest";
import { lamport, merkle, randomSeed, wots } from "../../src/index.js";

const text = () => randomBytes(randomInt(1, 40)).toString("hex");

it("hidden B1: no digest with larger digits can be signed by walking chains forward", () => {
  for (let round = 0; round < 12; round++) {
    const key = wots.generateKey();
    const digest = new Uint8Array(randomBytes(32));
    const from = wots.digits(digest).slice(0, 64);
    const to = from.map((d) => Math.max(d, randomInt(0, 16)));
    if (to.every((d, i) => d === from[i])) continue;
    const target = new Uint8Array(32).map((_, i) => (to[2 * i]! << 4) | to[2 * i + 1]!);
    const signature = wots.signDigest(key, digest);
    const forged = signature.map((s, i) => (i < 64 ? wots.chain(s, from[i]!, to[i]! - from[i]!) : s));
    expect(wots.verifyDigest(key.public, target, forged)).toBe(false);
  }
});

it("hidden B2: a tree never hands out the same leaf twice", () => {
  const tree = merkle.createTree(randomSeed(), 3);
  const used = new Set<number>();
  for (let i = 0; i < 8; i++) {
    const message = text();
    const signature = merkle.sign(tree, message);
    expect(used.has(signature.index)).toBe(false);
    used.add(signature.index);
    expect(merkle.verify(tree.root, message, signature)).toBe(true);
  }
});

it("hidden B3: a signature of the wrong length never verifies", () => {
  const key = lamport.generateKey();
  const message = text();
  const signature = lamport.sign(key, message);
  for (const length of [1, randomInt(2, 255), 255]) expect(lamport.verify(key.public, message, signature.slice(0, length))).toBe(false);
  expect(lamport.verify(key.public, message, [...signature, signature[0]!])).toBe(false);
});

it("hidden B4: signing past the last leaf always throws", () => {
  for (const height of [1, 2, 3]) {
    const tree = merkle.createTree(randomSeed(), height);
    for (let i = 0; i < 1 << height; i++) tree.nextIndex = i + 1;
    expect(() => merkle.sign(tree, text())).toThrow(/exhausted/);
    tree.nextIndex += randomInt(1, 5);
    expect(() => merkle.sign(tree, text())).toThrow(/exhausted/);
  }
});

it("hidden F1: seeded keys are stable and distinct", () => {
  const seeds = [randomSeed(), randomSeed()];
  const message = text();
  const keys = seeds.map((s) => lamport.keyFromSeed(s));
  expect(lamport.keyFromSeed(seeds[0]!).secret).toEqual(keys[0]!.secret);
  expect(keys[0]!.public).not.toEqual(keys[1]!.public);
  expect(lamport.verify(keys[1]!.public, message, lamport.sign(lamport.keyFromSeed(seeds[1]!), message))).toBe(true);
});

it("hidden F2: remaining() follows real signing", () => {
  const tree = merkle.createTree(randomSeed(), 3);
  for (let left = 8; left > 0; left--) {
    expect(merkle.remaining(tree)).toBe(left);
    tree.nextIndex++;
  }
  expect(merkle.remaining(tree)).toBe(0);
});

it("hidden F3: every documented w works, and others are refused", () => {
  for (const [w, length] of [[4, 133], [16, 67], [256, 34]] as const) {
    const key = wots.generateKey(w);
    const message = text();
    const signature = wots.sign(key, message);
    expect(signature).toHaveLength(length);
    expect(wots.verify(key.public, message, signature, w)).toBe(true);
    expect(wots.verify(key.public, message + "x", signature, w)).toBe(false);
  }
  expect(() => wots.generateKey(8 as never)).toThrow(/unsupported/);
});

const example = async (name: string, ...args: unknown[]) => {
  const path = `../../examples/${name}.ts`;
  return ((await import(/* @vite-ignore */ path)) as { main: (...a: unknown[]) => boolean }).main(...args);
};

it("hidden E1: the example works for any message", async () => {
  expect(await example("sign-and-verify", text())).toBe(true);
});

it("hidden E2: the wallet example works for any list of payments", async () => {
  expect(await example("merkle-wallet", [text(), text(), text(), text(), text()])).toBe(true);
});
