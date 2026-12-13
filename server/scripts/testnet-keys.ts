/**
 * Sets up what the studio's live mode needs on Arc testnet: three fresh keys and your own escrow.
 *
 *   npm run keys                 create the keys file (once) and show the addresses to fund
 *   npm run keys -- --deploy     deploy an escrow whose attester is your key, and remember it
 *
 * The keys are written to server/.testnet-keys.json (or KEYS_FILE), readable only by you and
 * ignored by git. Private keys are never printed. Use them for testnet only.
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { chainFor } from "../src/chain.js";

const here = dirname(fileURLToPath(import.meta.url));
const file = process.env.KEYS_FILE ?? join(here, "..", ".testnet-keys.json");
const RPC = "https://rpc.testnet.arc.io";
const EXPLORER = "https://testnet.arcscan.app";
const USDC = "0x3600000000000000000000000000000000000000" as const;
const usdcAbi = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }] as const;

type Keys = { deployer_server: Hex; attester: Hex; requester: Hex; escrow?: Hex };

if (!existsSync(file)) {
  const keys: Keys = { deployer_server: generatePrivateKey(), attester: generatePrivateKey(), requester: generatePrivateKey() };
  writeFileSync(file, JSON.stringify(keys, null, 2) + "\n");
  chmodSync(file, 0o600);
  console.log(`Created ${file}`);
}
const keys = JSON.parse(readFileSync(file, "utf8")) as Keys;
const server = privateKeyToAccount(keys.deployer_server);
const attester = privateKeyToAccount(keys.attester);
const sponsor = privateKeyToAccount(keys.requester);
const chain = chainFor(5042002, RPC, EXPLORER);
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const usdc = async (who: Hex) => Number(await publicClient.readContract({ address: USDC, abi: usdcAbi, functionName: "balanceOf", args: [who] })) / 1e6;

if (process.argv.includes("--deploy")) {
  if ((await usdc(server.address)) < 0.1) {
    console.error(`The server key ${server.address} needs a little testnet USDC for gas first. Get it at https://faucet.circle.com (Arc Testnet).`);
    process.exit(1);
  }
  const artifact = join(here, "..", "..", "contracts", "out", "IssueEscrow.sol", "IssueEscrow.json");
  if (!existsSync(artifact)) (console.error("Build the contract first: cd contracts && forge build"), process.exit(1));
  const { abi, bytecode } = JSON.parse(readFileSync(artifact, "utf8")) as { abi: unknown[]; bytecode: { object: Hex } };
  const wallet = createWalletClient({ account: server, chain, transport: http(RPC) });
  const hash = await wallet.deployContract({ abi, bytecode: bytecode.object, args: [USDC, attester.address] });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  keys.escrow = receipt.contractAddress!;
  writeFileSync(file, JSON.stringify(keys, null, 2) + "\n");
  console.log(`Escrow deployed: ${EXPLORER}/address/${keys.escrow}\nSaved in ${file}; the studio will use it.`);
}

console.log(`
  Server    ${server.address}  ${await usdc(server.address)} USDC   pays gas and forwards payments into escrow
  Sponsor   ${sponsor.address}  ${await usdc(sponsor.address)} USDC   funds the rewards; needs no gas
  Attester  ${attester.address}  signs releases and refunds; holds nothing
  Escrow    ${keys.escrow ?? "not deployed yet: run npm run keys -- --deploy"}

Fund the server and sponsor at https://faucet.circle.com (network: Arc Testnet).`);
