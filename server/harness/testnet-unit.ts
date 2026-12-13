/**
 * One task at the smallest reward, 0.00001 USDC (10 base units), on Arc testnet
 * through Circle's facilitator, and what it costs the server in gas.
 *
 *   KEYS_FILE=/path/keys.json ESCROW_ADDRESS=0x... npx tsx harness/testnet-unit.ts
 */
import { readFileSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { sign } from "@octokit/webhooks-methods";
import { usdcAbi } from "../src/abi.js";
import { createApp } from "../src/app.js";
import { Attester } from "../src/attester.js";
import { chainFor, Escrow, makeClients } from "../src/chain.js";
import { payFetch } from "../src/client.js";
import { FakeGitHub } from "../src/github.js";
import { bountyIdOf, fromBaseUnits } from "../src/ids.js";
import { BountyService } from "../src/service.js";
import { CircleFacilitatorSettler } from "../src/settle/circle.js";
import { Store } from "../src/store.js";

const RPC = "https://rpc.testnet.arc.io";
const EXPLORER = "https://testnet.arcscan.app";
const CHAIN_ID = 5042002;
const USDC = "0x3600000000000000000000000000000000000000" as const;
const REPO = "journeyman-demo/testnet";
const SECRET = "testnet-harness";
const UNIT = "0.00001";

const keys = JSON.parse(readFileSync(process.env.KEYS_FILE!, "utf8")) as Record<string, `0x${string}`>;
const escrowAddress = process.env.ESCROW_ADDRESS as `0x${string}`;
const acct = { server: privateKeyToAccount(keys.deployer_server!), attester: privateKeyToAccount(keys.attester!), requester: privateKeyToAccount(keys.requester!), worker: privateKeyToAccount(keys.worker!) };
const chain = chainFor(CHAIN_ID, RPC, EXPLORER);
const { publicClient, wallet } = makeClients(chain, acct.server);
const bal = (a: `0x${string}`) => publicClient.readContract({ address: USDC, abi: usdcAbi, functionName: "balanceOf", args: [a] });
const tx = (h: string) => `${EXPLORER}/tx/${h}`;

const escrow = new Escrow(publicClient, wallet, escrowAddress, USDC);
const github = new FakeGitHub();
const store = new Store();
const service = new BountyService(
  { escrow, settler: new CircleFacilitatorSettler(acct.server, { baseUrl: "https://api.circle.com/v1/facilitator/x402", chainId: CHAIN_ID }), attester: new Attester(acct.attester, CHAIN_ID, escrowAddress), github, store },
  { network: `eip155:${CHAIN_ID}`, usdc: USDC, payTo: acct.server.address, explorerUrl: EXPLORER, publicUrl: "https://journeyman.test", bountyLabel: "bounty", maxBountyUsdc: 50, defaultDeadlineHours: 24, autoSubmit: true, maxTimeoutSeconds: 12 },
);
const app = createApp({ service, store, webhookSecret: SECRET, publicUrl: "https://journeyman.test", info: { bountyLabel: "bounty" } });
const appFetch: typeof fetch = async (input, init) => app.request(String(input), init as RequestInit);
const hook = async (event: string, body: unknown) => {
  const raw = JSON.stringify(body);
  return app.request("/webhooks/github", { method: "POST", headers: { "content-type": "application/json", "x-github-event": event, "x-hub-signature-256": await sign(SECRET, raw) }, body: raw });
};

const out: Record<string, unknown> = {};
const runs = Number(process.env.RUNS ?? 2);
for (let i = 0; i < runs; i++) {
  const issue = (Date.now() % 1_000_000) + i;
  const pr = issue + 5_000_000;
  github.addIssue(REPO, { number: issue, labels: ["bounty"] });
  const before = { server: await bal(acct.server.address), requester: await bal(acct.requester.address), worker: await bal(acct.worker.address) };

  await hook("issues", { action: "labeled", repository: { full_name: REPO }, issue: { number: issue }, label: { name: "bounty" } });
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo: REPO, issue, amount: UNIT }) };
  const res = await payFetch("https://journeyman.test/fund", init, acct.requester, { maxAmount: 1000n, fetch: appFetch });
  const body = (await res.json()) as { settleTx?: string; fundTx?: string; error?: string };
  if (res.status !== 200) throw new Error(`funding ${UNIT} failed: ${res.status} ${JSON.stringify(body)}`);
  const claim = await hook("issue_comment", { action: "created", repository: { full_name: REPO }, issue: { number: issue }, comment: { body: "/claim", user: { login: "worker-agent", type: "User" } } });
  github.addPull(REPO, { number: pr, author: "worker-agent", body: `Fixes #${issue}\n\nPayout: ${acct.worker.address}\n\n- [x] An agent, operated by @brian` });
  github.files.set(`${REPO}#${pr}`, ["src/a.ts"]);
  await hook("pull_request", { action: "opened", repository: { full_name: REPO }, pull_request: { number: pr } });
  github.pulls.get(`${REPO}#${pr}`)!.merged = true;
  const merged = (await (await hook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: pr, merged: true } })).json()) as { released: { payoutTx: string }[] };

  const after = { server: await bal(acct.server.address), requester: await bal(acct.requester.address), worker: await bal(acct.worker.address) };
  out[`run ${i + 1}`] = {
    circleSettlement: tx(body.settleTx!),
    escrowFund: tx(body.fundTx!),
    claim: ((await claim.json()) as { result: string }).result,
    payout: tx(merged.released[0]!.payoutTx),
    escrowStatus: (await escrow.read(bountyIdOf(REPO, issue))).status,
    labels: github.issues.get(`${REPO}#${issue}`)!.labels,
    requesterPaid: fromBaseUnits(before.requester - after.requester),
    workerReceived: fromBaseUnits(after.worker - before.worker),
    serverGasCost: fromBaseUnits(before.server - after.server),
    botComments: github.comments.filter((c) => c.number === issue || c.number === pr).length,
  };
  console.log(JSON.stringify(out[`run ${i + 1}`], null, 1));
}
console.log("JSON " + JSON.stringify(out));
