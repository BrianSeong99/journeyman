/**
 * Requester agent: fund an issue with one paid call.
 *
 *   REQUESTER_PRIVATE_KEY=0x… npm run fund -- owner/repo 12 10
 *
 * Calls POST /fund, reads the 402, signs an EIP-3009 authorization for exactly
 * the quoted amount, and retries. MAX_USDC is the agent's spending cap.
 */
import "dotenv/config";
import { privateKeyToAccount } from "viem/accounts";
import { payFetch } from "../src/client.js";
import { toBaseUnits } from "../src/ids.js";

const [repo, issue, amount = "10"] = process.argv.slice(2);
const key = process.env.REQUESTER_PRIVATE_KEY as `0x${string}` | undefined;
const server = process.env.JOURNEYMAN_URL ?? process.env.PUBLIC_URL ?? "http://localhost:8787";
if (!repo || !issue || !key) {
  console.error("usage: REQUESTER_PRIVATE_KEY=0x… npm run fund -- <owner/repo> <issue> [amount USDC]");
  process.exit(1);
}

const account = privateKeyToAccount(key);
const res = await payFetch(
  `${server}/fund`,
  { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo, issue: Number(issue), amount }) },
  account,
  { maxAmount: toBaseUnits(process.env.MAX_USDC ?? amount) },
);
console.log(res.status, await res.json());
process.exit(res.ok ? 0 : 1);
