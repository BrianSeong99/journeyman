import "dotenv/config";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { escrowAbi } from "./abi.js";
import { createApp } from "./app.js";
import { Attester } from "./attester.js";
import { chainFor, Escrow, makeClients } from "./chain.js";
import { loadConfig } from "./config.js";
import { FakeGitHub, OctokitGitHub } from "./github.js";
import { BountyService } from "./service.js";
import { CircleFacilitatorSettler } from "./settle/circle.js";
import { LocalSettler } from "./settle/local.js";
import { Store } from "./store.js";

const config = loadConfig();
const chain = chainFor(config.CHAIN_ID, config.RPC_URL, config.EXPLORER_URL);
const serverAccount = privateKeyToAccount(config.SERVER_PRIVATE_KEY);
const attesterAccount = privateKeyToAccount(config.ATTESTER_PRIVATE_KEY);
const { publicClient, wallet } = makeClients(chain, serverAccount);

const escrow = new Escrow(publicClient, wallet, config.ESCROW_ADDRESS, config.USDC_ADDRESS);
const attester = new Attester(attesterAccount, config.CHAIN_ID, config.ESCROW_ADDRESS);
const store = new Store(config.DATA_FILE);
const github = config.GITHUB_TOKEN ? new OctokitGitHub(config.GITHUB_TOKEN) : new FakeGitHub();
const settler =
  config.SETTLER === "circle"
    ? new CircleFacilitatorSettler(serverAccount, { baseUrl: config.CIRCLE_FACILITATOR_URL, chainId: config.CHAIN_ID, apiKey: config.CIRCLE_API_KEY })
    : new LocalSettler(publicClient, wallet);

// Fail fast if the attester key doesn't match the deployed contract.
const onchainAttester = await publicClient.readContract({ address: config.ESCROW_ADDRESS, abi: escrowAbi, functionName: "attester" });
if (onchainAttester.toLowerCase() !== attester.address.toLowerCase()) {
  throw new Error(`ATTESTER_PRIVATE_KEY is ${attester.address} but the escrow expects ${onchainAttester}`);
}

const service = new BountyService(
  { escrow, settler, attester, github, store },
  {
    network: `eip155:${config.CHAIN_ID}`,
    usdc: config.USDC_ADDRESS,
    payTo: serverAccount.address,
    explorerUrl: config.EXPLORER_URL,
    publicUrl: config.PUBLIC_URL,
    bountyLabel: config.BOUNTY_LABEL,
    maxBountyUsdc: config.MAX_BOUNTY_USDC,
    defaultDeadlineHours: config.DEFAULT_DEADLINE_HOURS,
    autoSubmit: config.AUTO_SUBMIT,
    maxTimeoutSeconds: config.SETTLER === "circle" ? 12 : 300,
  },
);

const app = createApp({
  service,
  store,
  webhookSecret: config.GITHUB_WEBHOOK_SECRET,
  publicUrl: config.PUBLIC_URL,
  info: {
    name: "journeyman",
    network: `eip155:${config.CHAIN_ID}`,
    escrow: config.ESCROW_ADDRESS,
    usdc: config.USDC_ADDRESS,
    payTo: serverAccount.address,
    attester: attester.address,
    settler: settler.name,
    explorerUrl: config.EXPLORER_URL,
    bountyLabel: config.BOUNTY_LABEL,
  },
});

// Serve the board if it has been built (npm run build in ../web).
const webDist = new URL("../../web/dist", import.meta.url).pathname;
if (existsSync(webDist)) {
  app.use("/*", serveStatic({ root: webDist }));
  app.get("*", serveStatic({ path: `${webDist}/index.html` }));
}

// When workers claim with their own wallet, the server learns about it from the chain.
publicClient.watchContractEvent({
  address: config.ESCROW_ADDRESS,
  abi: escrowAbi,
  eventName: "Released",
  onLogs: (logs) => {
    for (const log of logs) {
      if (log.args.bountyId && log.transactionHash) void service.markReleased(log.args.bountyId, log.transactionHash).catch(console.error);
    }
  },
});

serve({ fetch: app.fetch, port: config.PORT }, ({ port }) => {
  console.log(`journeyman server on :${port}  settler=${settler.name}  github=${config.GITHUB_TOKEN ? "live" : "fake"}`);
});
