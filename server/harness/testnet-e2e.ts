/**
 * The real thing on Arc testnet: real USDC, Circle's Facilitator Service, a freshly
 * deployed IssueEscrow. GitHub is the in-memory stand-in; everything else is live.
 *
 *   KEYS_FILE=/path/keys.json npx tsx harness/testnet-e2e.ts
 *
 * keys.json: {"deployer_server","attester","requester","worker"} private keys.
 * The deployer_server wallet needs about 5 testnet USDC (faucet.circle.com).
 */
import { readFileSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { usdcAbi } from "../src/abi.js";
import { createApp } from "../src/app.js";
import { Attester } from "../src/attester.js";
import { chainFor, Escrow, makeClients } from "../src/chain.js";
import { payFetch } from "../src/client.js";
import { FakeGitHub } from "../src/github.js";
import { bountyIdOf, fromBaseUnits, toBaseUnits } from "../src/ids.js";
import { BountyService } from "../src/service.js";
import { CircleFacilitatorSettler } from "../src/settle/circle.js";
import { Store } from "../src/store.js";
import { sign } from "@octokit/webhooks-methods";

const RPC = process.env.RPC_URL ?? "https://rpc.testnet.arc.io";
const EXPLORER = process.env.EXPLORER_URL ?? "https://testnet.arcscan.app";
const CHAIN_ID = 5042002;
const USDC = "0x3600000000000000000000000000000000000000" as const;
const REPO = "journeyman-demo/testnet";
const SECRET = "testnet-harness";

const keys = JSON.parse(readFileSync(process.env.KEYS_FILE!, "utf8")) as Record<string, `0x${string}`>;
const acct = { server: privateKeyToAccount(keys.deployer_server!), attester: privateKeyToAccount(keys.attester!), requester: privateKeyToAccount(keys.requester!), worker: privateKeyToAccount(keys.worker!) };
const chain = chainFor(CHAIN_ID, RPC, EXPLORER);
const { publicClient, wallet } = makeClients(chain, acct.server);
const bal = (a: `0x${string}`) => publicClient.readContract({ address: USDC, abi: usdcAbi, functionName: "balanceOf", args: [a] });
const tx = (h: string) => `${EXPLORER}/tx/${h}`;
const report: Record<string, unknown> = {};
const step = (name: string, value: unknown) => {
  report[name] = value;
  console.log(`\n▸ ${name}\n  ${typeof value === "string" ? value : JSON.stringify(value)}`);
};
const send = async (hash: `0x${string}`) => {
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`reverted ${hash}`);
  return r;
};

step("server wallet balance (USDC)", fromBaseUnits(await bal(acct.server.address)));

// 1. Deploy the escrow (or reuse one).
let escrowAddress = process.env.ESCROW_ADDRESS as `0x${string}` | undefined;
if (!escrowAddress) {
  const art = JSON.parse(readFileSync(new URL("../../contracts/out/IssueEscrow.sol/IssueEscrow.json", import.meta.url), "utf8"));
  const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [USDC, acct.attester.address], account: acct.server, chain });
  const receipt = await send(hash);
  escrowAddress = receipt.contractAddress!;
  step("escrow deployed", { address: escrowAddress, tx: tx(hash), gasUsed: receipt.gasUsed.toString() });
}

// 2. Give the requester and the worker some USDC (the worker only needs gas for the self-claim).
for (const [who, amount] of [["requester", "3"], ["worker", "0.5"]] as const) {
  if ((await bal(acct[who].address)) < toBaseUnits(amount)) {
    const h = await wallet.writeContract({ address: USDC, abi: usdcAbi, functionName: "transfer", args: [acct[who].address, toBaseUnits(amount)], account: acct.server, chain });
    await send(h);
    step(`sent ${amount} USDC to ${who}`, tx(h));
  }
}

// 3. The real server, in process, with Circle as the settler.
const build = (autoSubmit: boolean) => {
  const escrow = new Escrow(publicClient, wallet, escrowAddress!, USDC);
  const github = new FakeGitHub();
  const store = new Store();
  const service = new BountyService(
    { escrow, settler: new CircleFacilitatorSettler(acct.server, { baseUrl: "https://api.circle.com/v1/facilitator/x402", chainId: CHAIN_ID }), attester: new Attester(acct.attester, CHAIN_ID, escrowAddress!), github, store },
    { network: `eip155:${CHAIN_ID}`, usdc: USDC, payTo: acct.server.address, explorerUrl: EXPLORER, publicUrl: "https://journeyman.test", bountyLabel: "bounty", maxBountyUsdc: 50, defaultDeadlineHours: 24, autoSubmit, maxTimeoutSeconds: 12 },
  );
  const app = createApp({ service, store, webhookSecret: SECRET, publicUrl: "https://journeyman.test", info: { bountyLabel: "bounty" } });
  const appFetch: typeof fetch = async (input, init) => app.request(String(input), init as RequestInit);
  const webhook = async (event: string, body: unknown) => {
    const raw = JSON.stringify(body);
    return app.request("/webhooks/github", { method: "POST", headers: { "content-type": "application/json", "x-github-event": event, "x-hub-signature-256": await sign(SECRET, raw) }, body: raw });
  };
  return { escrow, github, store, app, appFetch, webhook };
};
const run = Date.now() % 100000; // fresh issue numbers per run so bounty ids never collide
const fund = async (t: ReturnType<typeof build>, issue: number, amount: string) => {
  t.github.addIssue(REPO, { number: issue, title: `Testnet issue ${issue}`, labels: ["bounty"] });
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo: REPO, issue, amount }) };
  const first = await t.appFetch("https://journeyman.test/fund", init);
  const res = await payFetch("https://journeyman.test/fund", init, acct.requester, { maxAmount: toBaseUnits("5"), fetch: t.appFetch });
  const body = (await res.json()) as { settleTx?: string; fundTx?: string; error?: string };
  return { firstStatus: first.status, status: res.status, body };
};

// A. Fund through Circle, then pay out on merge (server submits).
const auto = build(true);
const A = run + 1;
const before = { requester: await bal(acct.requester.address), worker: await bal(acct.worker.address) };
const fa = await fund(auto, A, "1");
step("A. 402 then paid call", { first: fa.firstStatus, second: fa.status, error: fa.body.error });
if (fa.status !== 200) throw new Error("funding failed: " + JSON.stringify(fa.body));
step("A. Circle settlement tx", tx(fa.body.settleTx!));
step("A. escrow fund tx", tx(fa.body.fundTx!));
step("A. escrow state", await auto.escrow.read(bountyIdOf(REPO, A)).then((b) => ({ ...b, amount: fromBaseUnits(b.amount) })));
step("A. requester paid (USDC)", fromBaseUnits(before.requester - (await bal(acct.requester.address))));
step("A. server wallet holds after funding (USDC)", fromBaseUnits(await bal(acct.server.address)));

auto.github.addPull(REPO, { number: 900 + (run % 100), body: `Fixes #${A}\n\nPayout: ${acct.worker.address}`, merged: true });
const merged = await auto.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 900 + (run % 100), merged: true } });
const mergedBody = (await merged.json()) as { released: { payoutTx: string }[] };
step("A. payout tx", tx(mergedBody.released[0]!.payoutTx));
step("A. worker received (USDC)", fromBaseUnits((await bal(acct.worker.address)) - before.worker));
step("A. escrow status", (await auto.escrow.read(bountyIdOf(REPO, A))).status);

// B. Fund, then close the issue: refund.
const B = run + 2;
const fb = await fund(auto, B, "0.5");
if (fb.status !== 200) throw new Error("funding B failed: " + JSON.stringify(fb.body));
const rb = await bal(acct.requester.address);
const closed = await auto.webhook("issues", { action: "closed", repository: { full_name: REPO }, issue: { number: B, state_reason: "not_planned" } });
step("B. refund tx", tx(((await closed.json()) as { refundTx: string }).refundTx));
step("B. requester got back (USDC)", fromBaseUnits((await bal(acct.requester.address)) - rb));

// C. Fund, merge, and let the worker claim with its own wallet (pays its own gas in USDC).
const manual = build(false);
const C = run + 3;
const fc = await fund(manual, C, "0.5");
if (fc.status !== 200) throw new Error("funding C failed: " + JSON.stringify(fc.body));
manual.github.addPull(REPO, { number: 700, body: `Closes #${C}\nWallet: ${acct.worker.address}`, merged: true });
const mc = await manual.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 700, merged: true } });
const sig = ((await mc.json()) as { released: { signature: `0x${string}` }[] }).released[0]!.signature;
const w = makeClients(chain, acct.worker);
const wb = await bal(acct.worker.address);
const claimTx = await new Escrow(w.publicClient, w.wallet, escrowAddress, USDC).release(bountyIdOf(REPO, C), acct.worker.address, 700, sig);
step("C. worker self-claim tx", tx(claimTx));
step("C. worker net gain after its own gas (USDC)", fromBaseUnits((await bal(acct.worker.address)) - wb));

// D. A replayed release must fail on the live chain too.
const replay = await new Escrow(w.publicClient, w.wallet, escrowAddress, USDC).release(bountyIdOf(REPO, C), acct.worker.address, 700, sig).then(() => "ACCEPTED (bug)", (e: Error) => `rejected: ${e.message.split("\n")[0]}`);
step("D. replayed release", replay);

step("final balances (USDC)", { server: fromBaseUnits(await bal(acct.server.address)), requester: fromBaseUnits(await bal(acct.requester.address)), worker: fromBaseUnits(await bal(acct.worker.address)), escrow: fromBaseUnits(await bal(escrowAddress)) });
console.log("\nJSON " + JSON.stringify(report));
