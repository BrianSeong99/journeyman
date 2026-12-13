/**
 * The demo scenario on a real repository and a real chain: real issues, branches,
 * pull requests, CI runs and merges on GitHub, and real USDC on Arc testnet settled
 * through Circle's facilitator.
 *
 *   NODE_USE_ENV_PROXY=1 GITHUB_TOKEN=... KEYS_FILE=... ESCROW_ADDRESS=0x... \
 *     REPO=owner/name GIT_CLONE=/path/to/a/clone npx tsx scripts/run-github.ts
 *
 * Two things differ from a production deployment, and both are stated in what it posts:
 *  - Every issue, comment and pull request is created by the one account the token belongs
 *    to. The scenario's contributors are named in the text and in branch names.
 *  - This script tells the server about each event right after causing it, where a deployed
 *    server would hear about it from a GitHub webhook. The server then reads the real state
 *    back from GitHub's API before acting, exactly as it does for a webhook.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { serve } from "@hono/node-server";
import { Octokit } from "@octokit/rest";
import { keccak256, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { parse } from "yaml";
import { usdcAbi } from "../src/abi.js";
import { createApp } from "../src/app.js";
import { Attester } from "../src/attester.js";
import { chainFor, Escrow, makeClients } from "../src/chain.js";
import { payFetch } from "../src/client.js";
import { linkedIssues, OctokitGitHub, type GitHubClient } from "../src/github.js";
import { bountyIdOf, fromBaseUnits } from "../src/ids.js";
import { settings } from "../src/messages.js";
import { BountyService } from "../src/service.js";
import { CircleFacilitatorSettler } from "../src/settle/circle.js";
import { serveBoard } from "../src/static.js";
import { Store, type BountyRecord, type EventRecord } from "../src/store.js";
import { Ci, REPO_ROOT, TASKS, type CiResult, type TaskSpec } from "../sim/ci.js";
import { playProject, type Stage } from "../sim/project.js";

const RPC = "https://rpc.testnet.arc.io";
const EXPLORER = "https://testnet.arcscan.app";
const CHAIN_ID = 5042002;
const USDC = "0x3600000000000000000000000000000000000000" as const;
const UNIT = 10n;
const PROJECT_DIR = "demo/hashwick";

const need = (name: string) => process.env[name] ?? (console.error(`missing ${name}`), process.exit(1));
const fullName = need("REPO");
const REPO = fullName.toLowerCase();
const [owner, repo] = fullName.split("/") as [string, string];
const clone = need("GIT_CLONE");
const keys = JSON.parse(readFileSync(need("KEYS_FILE"), "utf8")) as Record<string, Hex>;
const escrowAddress = need("ESCROW_ADDRESS") as Hex;
const PORT = Number(process.env.PORT ?? 8787);
const PACE = Number(process.env.STEP_MS ?? 1200);

const octokit = new Octokit({ auth: need("GITHUB_TOKEN") });
const me = (await octokit.users.getAuthenticated()).data.login;
const log = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${line}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const git = (...args: string[]) => execFileSync("git", args, { cwd: clone, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// ---- chain and server ------------------------------------------------------
const acct = { server: privateKeyToAccount(keys.deployer_server!), attester: privateKeyToAccount(keys.attester!), sponsor: privateKeyToAccount(keys.requester!) };
const chain = chainFor(CHAIN_ID, RPC, EXPLORER);
const { publicClient, wallet } = makeClients(chain, acct.server);
const balance = (who: Hex) => publicClient.readContract({ address: USDC, abi: usdcAbi, functionName: "balanceOf", args: [who] });
const escrow = new Escrow(publicClient, wallet, escrowAddress, USDC);
const store = new Store();
settings.mention = false; // the contributors are not GitHub users; never notify strangers who share a name

/** Pull requests are all opened by one account; the scenario's contributor is the author the server should see. */
const personas = new Map<number, string>();
const branches = new Map<number, string>();
const real = new OctokitGitHub(process.env.GITHUB_TOKEN!, { graphql: false, login: me });
const github = new Proxy(real, {
  get(target, prop, receiver) {
    if (prop === "getPull") {
      return async (r: string, n: number) => {
        const pr = await target.getPull(r, n);
        return pr && personas.has(n) ? { ...pr, author: personas.get(n)! } : pr;
      };
    }
    const value = Reflect.get(target, prop, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  },
}) as GitHubClient;

const service = new BountyService(
  { escrow, settler: new CircleFacilitatorSettler(acct.server, { baseUrl: "https://api.circle.com/v1/facilitator/x402", chainId: CHAIN_ID }), attester: new Attester(acct.attester, CHAIN_ID, escrowAddress), github, store },
  { network: `eip155:${CHAIN_ID}`, usdc: USDC, payTo: acct.server.address, explorerUrl: EXPLORER, publicUrl: "https://journeyman.example", bountyLabel: "bounty", maxBountyUsdc: 50, defaultDeadlineHours: 168, autoSubmit: true, maxTimeoutSeconds: 12 },
);
const info = { network: `eip155:${CHAIN_ID}`, explorerUrl: EXPLORER, settler: "circle", bountyLabel: "bounty", escrow: escrowAddress };
const app = createApp({ service, store, webhookSecret: "unused-in-this-run", publicUrl: "https://journeyman.example", info, fundRatePerMinute: 1000 });
const appFetch: typeof fetch = async (input, init) => app.request(String(input), init as RequestInit);
serveBoard(app);
const server = serve({ fetch: app.fetch, port: PORT });

// ---- GitHub Actions is the judge -------------------------------------------
async function waitForCi(pr: number): Promise<{ conclusion: string; seconds: number; url: string }> {
  const started = Date.now();
  for (;;) {
    const sha = (await octokit.pulls.get({ owner, repo, pull_number: pr })).data.head.sha;
    const runs = (await octokit.checks.listForRef({ owner, repo, ref: sha })).data.check_runs.filter((c) => c.name === "task check");
    const done = runs.find((c) => c.status === "completed");
    if (done) {
      const took = done.started_at && done.completed_at ? (Date.parse(done.completed_at) - Date.parse(done.started_at)) / 1000 : (Date.now() - started) / 1000;
      return { conclusion: done.conclusion ?? "unknown", seconds: took, url: done.html_url ?? "" };
    }
    if (Date.now() - started > 8 * 60_000) throw new Error(`CI did not finish for pull request #${pr}`);
    await sleep(6000);
  }
}

const ciRuns: { pr: number; conclusion: string; seconds: number; url: string }[] = [];
class GitHubCi extends Ci {
  /** The local run predicts; GitHub's run decides. If they ever disagree, stop. */
  override async check(task: TaskSpec, changes: Record<string, string>, pr?: number): Promise<CiResult> {
    const local = await super.check(task, changes);
    if (pr === undefined) return local;
    const remote = await waitForCi(pr);
    ciRuns.push({ pr, ...remote });
    log(`CI on #${pr}: ${remote.conclusion} in ${Math.round(remote.seconds)}s`);
    if ((remote.conclusion === "success") !== local.green) throw new Error(`#${pr}: GitHub CI says ${remote.conclusion}, the local run says ${local.green ? "pass" : "fail"}`);
    return { ...local, seconds: remote.seconds };
  }
}

// ---- the stage: every action is a real one ---------------------------------
const write = (changes: Record<string, string>) => {
  for (const [path, content] of Object.entries(changes)) {
    const file = join(clone, PROJECT_DIR, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
};
const disclose = (body: string, who: string) =>
  body.replace("A person: @someone", "A person:").replace("@operator (model/tool: sim)", `@${me} (demo contributor \`${who}\`, scripted for the Journeyman live run)`);

const stage: Stage = {
  t: { store },
  funders: [acct.sponsor],
  record: (n) => store.get(bountyIdOf(REPO, n)),
  wallet: (name) => privateKeyToAccount(keccak256(toHex(`sim-wallet:${name}`))).address,
  amount: (units) => fromBaseUnits(BigInt(units) * UNIT),

  async openTask(body = "", title = "Task") {
    const footer = "\n\n---\n<sub>A task in the Journeyman live demo. The contributors in this run are scripted; the tests, the CI run and the payment are real.</sub>";
    const { data } = await octokit.issues.create({ owner, repo, title, body: body + footer, labels: ["bounty", "demo"] });
    log(`issue #${data.number}: ${title}`);
    await service.onIssueLabeled(REPO, data.number);
    return data.number;
  },
  async fund(n, funder, units) {
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo: REPO, issue: n, amount: fromBaseUnits(BigInt(units) * UNIT) }) };
    const res = await payFetch("https://journeyman.example/fund", init, funder, { maxAmount: 10_000n, fetch: appFetch });
    log(`fund #${n} with ${units} units: ${res.status}`);
    if (res.status !== 200) log(`  ${await res.text()}`);
    return res.status;
  },
  async comment(n, login, body) {
    await octokit.issues.createComment({ owner, repo, issue_number: n, body: `${body}\n\n<sub>Demo contributor: ${login}</sub>` });
    const result = await service.onComment(REPO, n, login, body);
    log(`#${n}: ${login} says ${body} -> ${result}`);
    return result;
  },
  async openPull(author, o) {
    const issue = linkedIssues(o.body)[0];
    const branch = `demo/${author}-${issue}-${Date.now().toString(36)}`;
    git("fetch", "-q", "origin", "main");
    git("checkout", "-q", "-B", branch, "origin/main");
    write(o.changes ?? {});
    git("add", "-A");
    git("commit", "-q", "-m", o.title ?? `Work on #${issue}`);
    git("push", "-q", "origin", branch);
    const { data } = await octokit.pulls.create({ owner, repo, title: o.title ?? `Work on #${issue}`, head: branch, base: "main", body: disclose(o.body, author) });
    personas.set(data.number, author);
    branches.set(data.number, branch);
    log(`pull request #${data.number} by ${author} for #${issue}`);
    await service.onPullChanged(REPO, data.number);
    return data.number;
  },
  async pushPull(n, _files, changes) {
    git("checkout", "-q", branches.get(n)!);
    write(changes ?? {});
    git("add", "-A");
    git("commit", "-q", "-m", "Finish the fix: cover every case the task asks for");
    git("push", "-q", "origin", branches.get(n)!);
    log(`pull request #${n}: new commit pushed`);
    await service.onPullChanged(REPO, n);
  },
  async closePull(n) {
    await octokit.pulls.update({ owner, repo, pull_number: n, state: "closed" });
    log(`pull request #${n} closed without merging`);
    await service.onPullClosed(REPO, n);
  },
  async mergePull(n) {
    const ci = await waitForCi(n);
    if (ci.conclusion !== "success") throw new Error(`refusing to merge #${n}: CI is ${ci.conclusion}`);
    const pr = (await octokit.pulls.get({ owner, repo, pull_number: n })).data;
    await octokit.pulls.merge({ owner, repo, pull_number: n, merge_method: "squash" });
    log(`pull request #${n} merged`);
    // GitHub closes the issues the description says it fixes; tell the server both things, as webhooks would.
    await Promise.all([service.onPullMerged(REPO, n), ...linkedIssues(pr.body ?? "").map((i) => service.onIssueClosed(REPO, i, "completed"))]);
  },
};

// ---- before anything is created --------------------------------------------
const wanted = [...(parse(readFileSync(join(REPO_ROOT, ".github", "labels.yml"), "utf8")) as { name: string; color: string; description?: string }[]), { name: "demo", color: "c5def5", description: "Part of the Journeyman live demo run" }];
const have = new Set((await octokit.paginate(octokit.issues.listLabelsForRepo, { owner, repo, per_page: 100 })).map((l) => l.name));
for (const label of wanted) if (!have.has(label.name)) await octokit.issues.createLabel({ owner, repo, ...label });
const before = { sponsor: await balance(acct.sponsor.address), server: await balance(acct.server.address), escrow: await balance(escrowAddress) };
log(`as ${me} on ${fullName}; sponsor holds ${fromBaseUnits(before.sponsor)} USDC, server ${fromBaseUnits(before.server)}, escrow ${fromBaseUnits(before.escrow)}`);
log(`board on http://localhost:${PORT}`);

type Frame = { dt: number; event: Omit<EventRecord, "id" | "at">; bounties: Partial<BountyRecord>[] };
const frames: Frame[] = [];
let last = Date.now();
const slim = ({ releaseSignature, refundSignature, claimants, ...rest }: BountyRecord) => rest;
store.onEvent((e) => {
  const now = Date.now();
  const { id, at, ...event } = e;
  const frame: Frame = { dt: now - last, event, bounties: [] };
  frames.push(frame);
  last = now;
  queueMicrotask(() => (frame.bounties = store.list().map(slim)));
});

// ---- run -------------------------------------------------------------------
const ci = new GitHubCi(PROJECT_DIR);
await ci.status();
const started = Date.now();
const run = await playProject(stage, ci, PACE, (line) => {
  log(`▸ ${line}`);
  store.log("caption", line);
});

// The duplicate pull request is still open; nothing is owed on it, so close it.
for (const [n, who] of personas) {
  const pr = (await octokit.pulls.get({ owner, repo, pull_number: n })).data;
  if (pr.state === "open") {
    await octokit.pulls.update({ owner, repo, pull_number: n, state: "closed" });
    await service.onPullClosed(REPO, n);
    log(`closed leftover pull request #${n} by ${who}`);
  }
}
for (const branch of new Set(branches.values())) {
  try {
    await octokit.git.deleteRef({ owner, repo, ref: `heads/${branch}` });
  } catch {
    // already gone
  }
}

const after = { sponsor: await balance(acct.sponsor.address), server: await balance(acct.server.address), escrow: await balance(escrowAddress) };
const tasks = TASKS.map((t) => {
  const record = store.get(bountyIdOf(REPO, run.issues[t.id]!));
  return {
    task: t.id,
    kind: t.kind,
    issue: `https://github.com/${fullName}/issues/${run.issues[t.id]}`,
    pullRequest: record?.prUrl,
    status: record?.status,
    rewardUsdc: record?.amount,
    paidTo: record?.paidTo,
    wallet: record?.worker,
    circleSettlement: record?.settleTx && `${EXPLORER}/tx/${record.settleTx}`,
    escrowFund: record?.fundTx && `${EXPLORER}/tx/${record.fundTx}`,
    payout: record?.payoutTx && `${EXPLORER}/tx/${record.payoutTx}`,
  };
});
const contributors = [...new Set(run.submissions.map((s) => s.contributor))];
const balances: Record<string, string> = {};
for (const who of contributors) balances[who] = fromBaseUnits(await balance(stage.wallet(who)));
const report = {
  scenario: "open-source project (Hashwick), 12 tasks of 4 kinds, on a real repository",
  repository: `https://github.com/${fullName}`,
  chain: "Arc testnet (5042002), settled through Circle's facilitator",
  escrow: `${EXPLORER}/address/${escrowAddress}`,
  github: "real issues, pull requests, CI runs and merges, all created by one account",
  contributors: "scripted from an answer key (no model is writing the code)",
  events: "delivered to the server by the runner, not by webhooks",
  wallMinutes: Math.round((Date.now() - started) / 6000) / 10,
  mergedAndPaid: run.submissions.filter((s) => s.outcome === "merged and paid").length,
  turnedAway: run.submissions.filter((s) => s.outcome !== "merged and paid").length,
  paidUsdc: stage.amount(run.paidUnits),
  sponsorSpentUsdc: fromBaseUnits(before.sponsor - after.sponsor),
  serverGasUsdc: fromBaseUnits(before.server - after.server),
  escrowChange: fromBaseUnits(after.escrow - before.escrow),
  githubCiRuns: ciRuns.length,
  githubCiSecondsMedian: ciRuns.map((r) => r.seconds).sort((a, b) => a - b)[Math.floor(ciRuns.length / 2)],
  localFinalFailures: run.finalFailures,
  contributorBalancesUsdc: balances,
  tasks,
  submissions: run.submissions,
  ciRuns,
};
console.log("REPORT " + JSON.stringify(report));
if (process.env.BENCH) {
  mkdirSync(dirname(process.env.BENCH), { recursive: true });
  writeFileSync(process.env.BENCH, JSON.stringify(report, null, 2) + "\n");
}
if (process.env.RECORD) {
  const seen = new Map<string, string>();
  for (const f of frames) {
    f.bounties = f.bounties.filter((b) => {
      const text = JSON.stringify({ ...b, updatedAt: 0 });
      if (seen.get(b.bountyId!) === text) return false;
      seen.set(b.bountyId!, text);
      return true;
    });
  }
  writeFileSync(process.env.RECORD, JSON.stringify({ repo: REPO, info, frames }));
}
log("done");
server.close();
process.exit(0);
