// A wallet that can sign several times: one Merkle tree of one-time keys.
//   npx tsx examples/merkle-wallet.ts
import { pathToFileURL } from "node:url";
import { merkle, randomSeed } from "../src/index.js";

export function main(messages = ["first payment", "second payment", "third payment"]): boolean {
  const wallet = merkle.createTree(randomSeed(), 3); // 8 signatures
  let ok = true;
  for (const message of messages) {
    const signature = merkle.sign(wallet, message);
    const valid = merkle.verify(wallet.root, message, signature);
    console.log(`leaf ${signature.index}: ${valid ? "valid" : "INVALID"}`);
    ok &&= valid;
  }
  return ok;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
