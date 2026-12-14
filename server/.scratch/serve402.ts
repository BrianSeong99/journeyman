// Scratch: the real server code, configured like the studio for Arc testnet, with an in-memory GitHub.
// Only answers quotes; no key here can move money.
import { serve } from "@hono/node-server";
import { readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createApp } from "../src/app.js";
import { Attester } from "../src/attester.js";
import { chainFor, Escrow, makeClients } from "../src/chain.js";
import { BountyService } from "../src/service.js";
import { CircleFacilitatorSettler } from "../src/settle/circle.js";
import { Store } from "../src/store.js";
import { FakeGitHub } from "../src/github.js";

const CHAIN_ID = 5042002, RPC = "https://rpc.testnet.arc.io", USDC = "0x3600000000000000000000000000000000000000" as const;
const ESCROW = "0x0439de78cf41211128452e1e7cc71b305edc9c73" as const;
const keys = JSON.parse(readFileSync("/home/claude/testnet/keys.json", "utf8"));
const payTo = privateKeyToAccount(keys.deployer_server).address;
const throwaway = privateKeyToAccount(generatePrivateKey());
const { publicClient, wallet } = makeClients(chainFor(CHAIN_ID, RPC, "https://testnet.arcscan.app"), throwaway);
const escrow = new Escrow(publicClient, wallet, ESCROW, USDC);
const github = new FakeGitHub();
github.addIssue("BrianSeong99/journeyman", { number: 82, title: "Add a Rust version of the Fibonacci demo", labels: ["bounty"] });
const store = new Store();
const service = new BountyService(
  { escrow, settler: new CircleFacilitatorSettler(throwaway, { baseUrl: "https://api.circle.com/v1/facilitator/x402", chainId: CHAIN_ID }), attester: new Attester(throwaway, CHAIN_ID, ESCROW), github, store },
  { network: `eip155:${CHAIN_ID}`, usdc: USDC, payTo, explorerUrl: "https://testnet.arcscan.app", publicUrl: "http://localhost:8787", bountyLabel: "bounty", maxBountyUsdc: 50, defaultDeadlineHours: 168, autoSubmit: true, maxTimeoutSeconds: 12, requireTaskForm: false, maxActiveClaims: 10 },
);
const app = createApp({ service, store, webhookSecret: "unused", publicUrl: "http://localhost:8787", info: { network: `eip155:${CHAIN_ID}`, explorerUrl: "https://testnet.arcscan.app", settler: "circle", bountyLabel: "bounty", escrow: ESCROW }, fundRatePerMinute: 1000 });
serve({ fetch: app.fetch, port: 8787, hostname: "127.0.0.1" });
console.log("listening");
