import { expect, it } from "vitest";

const run = async (name: string, ...args: unknown[]) => {
  const path = `../examples/${name}.ts`;
  const mod = (await import(/* @vite-ignore */ path)) as { main: (...a: unknown[]) => boolean };
  return mod.main(...args);
};

it("E1: examples/sign-and-verify.ts signs a message and checks it", async () => {
  expect(await run("sign-and-verify")).toBe(true);
});

it("E2: examples/merkle-wallet.ts signs several payments from one tree", async () => {
  expect(await run("merkle-wallet")).toBe(true);
});
