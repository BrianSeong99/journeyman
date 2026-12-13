/**
 * Worker agent: claim a released bounty with its own wallet (AUTO_SUBMIT=false).
 *
 *   WORKER_PRIVATE_KEY=0x… npm run claim -- owner/repo 12
 *
 * Reads the signed release from the server and submits it to the escrow.
 * On Arc the gas is paid in USDC from the same wallet.
 */
import "dotenv/config";
import { privateKeyToAccount } from "viem/accounts";
import { chainFor, Escrow, makeClients } from "../src/chain.js";
import { bountyIdOf } from "../src/ids.js";

const [repo, issue] = process.argv.slice(2);
const key = process.env.WORKER_PRIVATE_KEY as `0x${string}` | undefined;
const server = process.env.JOURNEYMAN_URL ?? process.env.PUBLIC_URL ?? "http://localhost:8787";
if (!repo || !issue || !key) {
  console.error("usage: WORKER_PRIVATE_KEY=0x… npm run claim -- <owner/repo> <issue>");
  process.exit(1);
}

const info = (await (await fetch(`${server}/api/info`)).json()) as { network: string; escrow: `0x${string}`; usdc: `0x${string}` };
const bounty = (await (await fetch(`${server}/api/bounties/${bountyIdOf(repo, Number(issue))}`)).json()) as {
  bountyId: `0x${string}`;
  worker?: `0x${string}`;
  pr?: number;
  releaseSignature?: `0x${string}`;
  status: string;
};
if (!bounty.releaseSignature || !bounty.worker || !bounty.pr) {
  console.error(`no signed release yet (status: ${bounty.status}). Has the pull request been merged?`);
  process.exit(1);
}

const chainId = Number(info.network.split(":")[1]);
const chain = chainFor(chainId, process.env.RPC_URL ?? "https://rpc.testnet.arc.io");
const { publicClient, wallet } = makeClients(chain, privateKeyToAccount(key));
const escrow = new Escrow(publicClient, wallet, info.escrow, info.usdc);
const tx = await escrow.release(bounty.bountyId, bounty.worker, bounty.pr, bounty.releaseSignature);
console.log(`released to ${bounty.worker}: ${tx}`);
