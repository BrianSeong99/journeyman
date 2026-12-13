/**
 * The whole story on your laptop, no GitHub and no testnet needed:
 * a local chain, a mock USDC, the real server, and two scripted agents.
 * Open http://localhost:8787 to watch the board while it runs.
 *
 *   npm run demo:local            (needs `anvil` from Foundry on PATH)
 */
import { serve } from "@hono/node-server";
import { payFetch } from "../src/client.js";
import { serveBoard } from "../src/static.js";
import { fromBaseUnits } from "../src/ids.js";
import { setup, startAnvil } from "../test/helpers.js";

const PORT = Number(process.env.PORT ?? 8787);
const STEP = Number(process.env.STEP_MS ?? 2500);
const REPO = "journeyman-demo/calculator";
const pause = (ms = STEP) => new Promise((r) => setTimeout(r, ms));
const say = (line: string) => console.log(`\n▸ ${line}`);

const anvil = await startAnvil(8545);
const t = await setup(8545);
const boardBuilt = serveBoard(t.app);
const server = serve({ fetch: t.app.fetch, port: PORT });
const base = `http://localhost:${PORT}`;
console.log(`Journeyman local demo on ${base}${boardBuilt ? "" : "  (board not built: run `npm run build` in web/)"}`);
await pause(Number(process.env.START_DELAY_MS ?? 4000));

const issues = [
  { number: 12, title: "divide() returns Infinity instead of throwing on zero", amount: "10" },
  { number: 13, title: "parse() drops the sign on negative decimals", amount: "6" },
  { number: 14, title: "Flaky rounding test on sqrt()", amount: "4" },
];

say("The maintainer labels three issues as bounties");
for (const i of issues) {
  t.github.addIssue(REPO, { number: i.number, title: i.title, labels: ["bounty"] });
  await t.webhook("issues", { action: "labeled", repository: { full_name: REPO }, issue: { number: i.number }, label: { name: "bounty" } });
  await pause(STEP / 3);
}
await pause();

const fund = async (issue: number, amount: string) => {
  const body = JSON.stringify({ repo: REPO, issue, amount });
  const first = await fetch(`${base}/fund`, { method: "POST", headers: { "content-type": "application/json" }, body });
  console.log(`  POST /fund → ${first.status} ${first.statusText} (price: ${amount} USDC)`);
  const paid = await payFetch(`${base}/fund`, { method: "POST", headers: { "content-type": "application/json" }, body }, t.accounts.requester, { maxAmount: 20_000_000n });
  console.log(`  signed and retried → ${paid.status}`, await paid.json());
};

say("A requester agent funds each one with a single paid call (x402)");
for (const i of issues) {
  await fund(i.number, i.amount);
  await pause(STEP / 2);
}
await pause();

const worker = t.accounts.worker.address;
say("A worker agent opens a pull request for #12 and names its payout wallet");
t.github.addPull(REPO, { number: 31, title: "Throw on division by zero", body: `Fixes #12\n\nPayout: ${worker}` });
await t.webhook("pull_request", { action: "opened", repository: { full_name: REPO }, pull_request: { number: 31 } });
await pause();

say("Another pull request arrives for #13");
t.github.addPull(REPO, { number: 32, title: "Keep the sign when parsing decimals", body: `Closes #13\n\nPayout: ${worker}` });
await t.webhook("pull_request", { action: "opened", repository: { full_name: REPO }, pull_request: { number: 32 } });
await pause();

for (const pr of [31, 32]) {
  say(`CI is green and the maintainer merges #${pr}. The merge releases the escrow`);
  t.github.pulls.get(`${REPO}#${pr}`)!.merged = true;
  const res = await t.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: pr, merged: true } });
  console.log("  ", await res.json());
  console.log(`  worker balance: ${fromBaseUnits(await t.balanceOf(worker))} USDC`);
  await pause();
}

say("Nobody fixes #14, the maintainer closes it, and the funder gets the money back");
await t.webhook("issues", { action: "closed", repository: { full_name: REPO }, issue: { number: 14, state_reason: "not_planned" } });
console.log(`  requester balance: ${fromBaseUnits(await t.balanceOf(t.accounts.requester.address))} USDC`);

say("What the bot wrote on GitHub");
for (const c of t.github.comments) console.log(`\n  [${c.repo}#${c.number}]\n  ${c.body.replace(/\n/g, "\n  ")}`);

if (process.env.KEEP_OPEN === "false") {
  server.close();
  anvil.kill();
  process.exit(0);
}
console.log(`\nDone. The board stays up at ${base}. Ctrl+C to stop.`);
process.on("SIGINT", () => {
  server.close();
  anvil.kill();
  process.exit(0);
});
