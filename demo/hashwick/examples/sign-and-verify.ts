// Sign one message with a Winternitz one-time key and check the signature.
//   npx tsx examples/sign-and-verify.ts
import { pathToFileURL } from "node:url";
import { wots } from "../src/index.js";

export function main(message = "pay 5 USDC to alice"): boolean {
  const key = wots.generateKey();
  const signature = wots.sign(key, message);
  const valid = wots.verify(key.public, message, signature);
  console.log(`signature: ${signature.length} chains, ${signature.length * 32} bytes`);
  console.log(`valid: ${valid}`);
  return valid && !wots.verify(key.public, message + "!", signature);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
