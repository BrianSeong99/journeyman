import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { signatureBytes } from "../src/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readme = readFileSync(join(root, "README.md"), "utf8");

it("D1: every code block in the README runs", async () => {
  const blocks = [...readme.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]!);
  expect(blocks.length).toBeGreaterThan(0);
  for (const [i, block] of blocks.entries()) {
    const file = join(root, "test", `.readme-block-${i}-${Date.now()}.ts`);
    writeFileSync(file, block.replaceAll('from "hashwick"', 'from "../src/index.js"'));
    try {
      await import(/* @vite-ignore */ pathToFileURL(file).href);
    } finally {
      rmSync(file, { force: true });
    }
  }
});

it("D2: the sizes table matches what the code produces", () => {
  const row = (label: string) => Number(new RegExp(`\\| ${label} \\| ([\\d,]+) \\|`).exec(readme)?.[1]?.replaceAll(",", ""));
  expect(row("Lamport")).toBe(signatureBytes("lamport"));
  expect(row("WOTS, w = 4")).toBe(signatureBytes("wots", { w: 4 }));
  expect(row("WOTS, w = 16")).toBe(signatureBytes("wots", { w: 16 }));
  expect(row("WOTS, w = 256")).toBe(signatureBytes("wots", { w: 256 }));
  expect(row("Merkle, height 10, w = 16")).toBe(signatureBytes("merkle", { w: 16, height: 10 }));
});

it("D3: every relative link in the README points at a file that exists", () => {
  const links = [...readme.matchAll(/\]\((?!https?:)([^)#]+)/g)].map((m) => m[1]!);
  expect(links.length).toBeGreaterThan(0);
  // Links that leave the project folder belong to the host repository and are not checked here.
  for (const link of links.filter((l) => !l.startsWith(".."))) expect(existsSync(join(root, link)), link).toBe(true);
});
