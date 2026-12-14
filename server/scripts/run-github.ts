/**
 * The demo scenario on a real repository and a real chain: real issues, branches,
 * pull requests, CI runs and merges on GitHub, and real USDC on Arc testnet settled
 * through Circle's facilitator.
 *
 *   npm run live -- owner/name --check     # verify identities and balances; creates nothing
 *   npm run live -- owner/name             # the run
 *
 * Identities. With GitHub Apps in server/.apps/ (see scripts/create-apps.ts) the run has
 * three kinds of actor: you (issues and merges), the Journeyman bot App (labels and payment
 * records) and agent Apps (claims and pull requests). Without them, everything is done by
 * the one account your token belongs to.
 *
 * Settings, all optional: GITHUB_TOKEN (default: `gh auth token`), KEYS_FILE (default:
 * server/.testnet-keys.json), ESCROW_ADDRESS, GIT_CLONE (default: a fresh temporary clone).
 *
 * Two things differ from a production deployment, and both are stated in what it posts:
 *  - The contributors are scripted, whichever identities they post under.
 *  - This script tells the server about each event right after causing it, where a deployed
 *    server would hear about it from a GitHub webhook. The server then reads the real state
 *    back from GitHub's API before acting, exactly as it does for a webhook.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
import { botEmail, botLogin, installationToken, type AppCredentials } from "../src/github-app.js";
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

const args = process.argv.slice(2);
const CHECK = args.includes("--check");
const RESET = args.includes("--reset");
const fullName = args.find((a) => a.includes("/")) ?? process.env.REPO ?? (console.error("usage: npm run live -- owner/name [--check]"), process.exit(1));
const REPO = fullName.toLowerCase();
const [owner, repo] = fullName.split("/") as [string, string];
const here = join(REPO_ROOT, "server");
const keysFile = process.env.KEYS_FILE ?? join(here, ".testnet-keys.json");
if (!existsSync(keysFile)) (console.error(`no testnet keys at ${keysFile} (set KEYS_FILE)`), process.exit(1));
const keys = JSON.parse(readFileSync(keysFile, "utf8")) as Record<string, Hex>;
const escrowAddress = (process.env.ESCROW_ADDRESS ?? "0x0439de78cf41211128452e1e7cc71b305edc9c73") as Hex;
const PORT = Number(process.env.PORT ?? 8787);
const PACE = Number(process.env.STEP_MS ?? 1200);
const token = process.env.GITHUB_TOKEN ?? execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();

/** You: opens issues, merges and closes pull requests. */
const octokit = new Octokit({ auth: token });
const self = (await octokit.users.getAuthenticated()).data;
const me = self.login;
const log = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${line}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- identities ------------------------------------------------------------
const appsDir = join(here, ".apps");
const apps = existsSync(appsDir) ? readdirSync(appsDir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(appsDir, f), "utf8")) as AppCredentials) : [];
const botApp = apps.find((a) => a.key === "bot");
const agentApps = apps.filter((a) => a.key.startsWith("agent-")).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
const separate = Boolean(botApp && agentApps.length > 0);
interface Agent {
  login: string;
  octokit: Octokit;
  token: string;
  name: string;
  email: string;
}
const agents: Agent[] = [];
if (separate) {
  for (const app of agentApps) {
    const t = await installationToken(app);
    agents.push({ login: botLogin(app), octokit: new Octokit({ auth: t }), token: t, name: botLogin(app), email: botEmail(app) });
  }
}
const botToken = separate ? await installationToken(botApp!) : token;
const botName = separate ? botLogin(botApp!) : me;
/** The scenario has eight named contributors; with fewer agent identities they share. */
const CAST = ["nyx", "rook", "moth", "halo", "sable", "quill", "ember", "flint"];
const agentFor = (persona: string): Agent | undefined => (separate ? agents[Math.max(0, CAST.indexOf(persona)) % agents.length] : undefined);
const actorName = (persona: string) => agentFor(persona)?.login ?? persona;

const clone = process.env.GIT_CLONE ?? mkdtempSync(join(tmpdir(), "journeyman-live-"));
const git = (...a: string[]) => execFileSync("git", a, { cwd: clone, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const remote = (t: string) => `https://x-access-token:${t}@github.com/${owner}/${repo}.git`;
if (!existsSync(join(clone, ".git"))) execFileSync("git", ["clone", "-q", process.env.GIT_CLONE_URL ?? remote(token), clone], { stdio: ["ignore", "pipe", "pipe"] });

git("fetch", "-q", "origin", "main");
git("checkout", "-q", "-B", "main", "origin/main");

// ---- chain and server ------------------------------------------------------
const acct = { server: privateKeyToAccount(keys.deployer_server!), attester: privateKeyToAccount(keys.attester!), sponsor: privateKeyToAccount(keys.requester!) };
const chain = chainFor(CHAIN_ID, RPC, EXPLORER);
const { publicClient, wallet } = makeClients(chain, acct.server);
const balance = (who: Hex) => publicClient.readContract({ address: USDC, abi: usdcAbi, functionName: "balanceOf", args: [who] });
const escrow = new Escrow(publicClient, wallet, escrowAddress, USDC);
const store = new Store();

/** Closes what an interrupted run left open: demo issues (refunding any reward still in escrow), pull requests and branches. */
async function closeUnfinished() {
  const dry = process.env.NO_PUSH === "1";
  const attester = new Attester(acct.attester, CHAIN_ID, escrowAddress);
  const stale = await octokit.paginate(octokit.issues.listForRepo, { owner, repo, state: "open", labels: "demo", per_page: 100 });
  for (const item of stale.filter((i) => !i.pull_request)) {
    const id = bountyIdOf(REPO, item.number);
    const onchain = await escrow.read(id);
    if (dry) {
      log(`#${item.number}: would be closed${onchain.status === "funded" ? `, refunding ${fromBaseUnits(onchain.amount)} USDC` : ""}`);
      continue;
    }
    if (onchain.status === "funded") {
      const tx = await escrow.refund(id, await attester.signRefund(id));
      log(`#${item.number}: refunded ${fromBaseUnits(onchain.amount)} USDC to the sponsor (${tx})`);
    }
    const labels = ["bounty", "demo", ...(onchain.status === "funded" ? ["refunded"] : [])];
    await octokit.issues.update({ owner, repo, issue_number: item.number, state: "closed", state_reason: "not_planned", labels });
    log(`#${item.number}: closed, the run it belonged to did not finish`);
  }
  if (dry) return;
  const pulls = await octokit.paginate(octokit.pulls.list, { owner, repo, state: "open", per_page: 100 });
  for (const pr of pulls.filter((p) => p.head.ref.startsWith("demo/"))) {
    await octokit.pulls.update({ owner, repo, pull_number: pr.number, state: "closed" });
    log(`pull request #${pr.number}: closed`);
  }
  const refs = await octokit.paginate(octokit.git.listMatchingRefs, { owner, repo, ref: "heads/demo/", per_page: 100 });
  for (const r of refs) await octokit.git.deleteRef({ owner, repo, ref: r.ref.replace(/^refs\//, "") }).catch(() => {});
  if (refs.length) log(`${refs.length} leftover demo branches deleted`);
}

// ---- reopening the tasks ---------------------------------------------------
if (RESET) {
  // Puts demo/hashwick back to its published state, with all twelve tasks open, by copying
  // the untouched starting copy over it. The judge and the note in its README are kept.
  // Whatever an unfinished run left behind is closed first, and its locked rewards refunded.
  await closeUnfinished();
  const from = join(clone, "demo", "hashwick-start");
  const to = join(clone, PROJECT_DIR);
  const note = /\*\*This project is a demo target\.\*\*[^\n]*/;
  let liveNote = note.exec(readFileSync(join(to, "README.md"), "utf8"))?.[0];
  // The kept note is taken from the solved README, so undo any task's fix that landed inside it.
  for (const t of TASKS) for (const c of t.changes) if (liveNote && c.file === "README.md" && c.published !== null) liveNote = liveNote.replace(c.fixed, c.published);
  for (const part of ["src", "examples", "docs", "test", "hidden"]) {
    rmSync(join(to, part), { recursive: true, force: true });
    if (existsSync(join(from, part))) cpSync(join(from, part), join(to, part), { recursive: true });
  }
  const readme = readFileSync(join(from, "README.md"), "utf8");
  writeFileSync(join(to, "README.md"), liveNote ? readme.replace(note, liveNote) : readme);
  git("add", "-A");
  if (git("status", "--porcelain") === "") {
    log("demo/hashwick is already in its starting state");
  } else {
    git("-c", `user.name=${process.env.GIT_NAME ?? self.name ?? me}`, "-c", `user.email=${process.env.GIT_EMAIL ?? `${self.id}+${me}@users.noreply.github.com`}`, "commit", "-q", "-m", "Reopen the demo project's twelve tasks for another live run");
    if (process.env.NO_PUSH === "1") log("reset committed in the working clone; not pushed (NO_PUSH=1)");
    else {
      git("push", "-q", "origin", "main");
      log(`demo/hashwick on ${fullName} is back to its starting state: twelve tasks open`);
    }
  }
  process.exit(0);
}

settings.mention = false; // the contributors are not GitHub users; never notify strangers who share a name

/**
 * With one account, every pull request has the same author, so the server is told which
 * contributor each belongs to. With separate identities it reads the real author.
 */
const personas = new Map<number, string>();
const branches = new Map<number, string>();
const real = new OctokitGitHub(botToken, { graphql: false, login: botName });
const github = new Proxy(real, {
  get(target, prop, receiver) {
    if (prop === "getPull" && !separate) {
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
/** Commits and pushes as the contributor's own identity when it has one. */
const commitAndPush = (who: string, branch: string, message: string) => {
  const agent = agentFor(who);
  git("add", "-A");
  git(...(agent ? ["-c", `user.name=${agent.name}`, "-c", `user.email=${agent.email}`] : []), "commit", "-q", "-m", message);
  git("push", "-q", agent ? remote(agent.token) : "origin", branch);
};

const stage: Stage = {
  t: { store },
  funders: [acct.sponsor],
  record: (n) => store.get(bountyIdOf(REPO, n)),
  wallet: (name) => privateKeyToAccount(keccak256(toHex(`sim-wallet:${actorName(name)}`))).address,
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
  async comment(n, persona, body) {
    const agent = agentFor(persona);
    await (agent?.octokit ?? octokit).issues.createComment({ owner, repo, issue_number: n, body: agent ? body : `${body}\n\n<sub>Demo contributor: ${persona}</sub>` });
    const result = await service.onComment(REPO, n, actorName(persona), body);
    log(`#${n}: ${actorName(persona)} says ${body} -> ${result}`);
    return result;
  },
  async openPull(persona, o) {
    const issue = linkedIssues(o.body)[0];
    const agent = agentFor(persona);
    const branch = `demo/${persona}-${issue}-${Date.now().toString(36)}`;
    git("fetch", "-q", "origin", "main");
    git("checkout", "-q", "-B", branch, "origin/main");
    write(o.changes ?? {});
    commitAndPush(persona, branch, o.title ?? `Work on #${issue}`);
    const { data } = await (agent?.octokit ?? octokit).pulls.create({ owner, repo, title: o.title ?? `Work on #${issue}`, head: branch, base: "main", body: disclose(o.body, persona) });
    personas.set(data.number, persona);
    branches.set(data.number, branch);
    log(`pull request #${data.number} by ${actorName(persona)} for #${issue}`);
    await service.onPullChanged(REPO, data.number);
    return data.number;
  },
  async pushPull(n, _files, changes) {
    git("checkout", "-q", branches.get(n)!);
    write(changes ?? {});
    commitAndPush(personas.get(n)!, branches.get(n)!, "Finish the fix: cover every case the task asks for");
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
const before = { sponsor: await balance(acct.sponsor.address), server: await balance(acct.server.address), escrow: await balance(escrowAddress) };
log(`repository ${fullName}; you are ${me}`);
log(separate ? `bot: ${botName}; contributors: ${agents.map((a) => a.login).join(", ")}` : "one account does everything (no Apps found in server/.apps; see scripts/create-apps.ts)");
log(`Arc testnet: sponsor holds ${fromBaseUnits(before.sponsor)} USDC, server ${fromBaseUnits(before.server)}, escrow ${fromBaseUnits(before.escrow)}`);
{
  // Read-only, and done before every run: prove each identity can see the repository, that the
  // money is there, and that every task can still be solved from what is on main.
  const problems: string[] = [];
  const can = async (who: string, o: Octokit) => {
    try {
      await o.issues.listForRepo({ owner, repo, per_page: 1 });
      log(`  ok    ${who} can read ${fullName}`);
    } catch (err) {
      problems.push(`${who} cannot read ${fullName}: ${(err as Error).message}`);
    }
  };
  await can(me, octokit);
  if (separate) {
    await can(botName, new Octokit({ auth: botToken }));
    for (const a of agents) await can(a.login, a.octokit);
  }
  const perms = (await octokit.repos.get({ owner, repo })).data.permissions;
  if (!perms?.push) problems.push(`${me} cannot push to ${fullName}`);
  const needed = TASKS.reduce((n, t) => n + BigInt(t.units) * UNIT, 0n);
  if (before.sponsor < needed) problems.push(`the sponsor needs ${fromBaseUnits(needed)} USDC and holds ${fromBaseUnits(before.sponsor)}`);
  if (before.server < 100_000n) problems.push(`the server wallet needs about 0.1 USDC for gas and holds ${fromBaseUnits(before.server)}`);
  if (((await publicClient.getCode({ address: escrowAddress })) ?? "0x") === "0x") problems.push(`no contract at ${escrowAddress}`);
  const open = (await new Ci(PROJECT_DIR, clone).status()).failed.filter((name) => !name.startsWith("hidden"));
  log(`  ${PROJECT_DIR} on main has ${open.length} open task${open.length === 1 ? "" : "s"}`);
  if (open.length !== TASKS.length) problems.push(`${PROJECT_DIR} needs all ${TASKS.length} tasks open to start; run again with --reset to reopen them`);
  for (const t of TASKS)
    for (const c of t.changes) {
      const path = join(clone, PROJECT_DIR, c.file);
      if (c.published === null ? existsSync(path) : !existsSync(path) || !readFileSync(path, "utf8").includes(c.published))
        problems.push(`${t.id} cannot be solved: ${PROJECT_DIR}/${c.file} on main is not in its starting state; run again with --reset`);
    }
  for (const p of problems) log(`  FAIL  ${p}`);
  if (CHECK || problems.length) {
    log(problems.length ? "not ready; nothing was created" : `ready: ${TASKS.length} issues and about 15 pull requests would be created on ${fullName}`);
    process.exit(problems.length ? 1 : 0);
  }
}
const wanted = [...(parse(readFileSync(join(REPO_ROOT, ".github", "labels.yml"), "utf8")) as { name: string; color: string; description?: string }[]), { name: "demo", color: "c5def5", description: "Part of the Journeyman live demo run" }];
const have = new Set((await octokit.paginate(octokit.issues.listLabelsForRepo, { owner, repo, per_page: 100 })).map((l) => l.name));
for (const label of wanted) if (!have.has(label.name)) await octokit.issues.createLabel({ owner, repo, ...label });
serveBoard(app);
const server = serve({ fetch: app.fetch, port: PORT });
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
const ci = new GitHubCi(PROJECT_DIR, clone);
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
for (const who of contributors) balances[actorName(who)] = fromBaseUnits(await balance(stage.wallet(who)));
const report = {
  scenario: "open-source project (Hashwick), 12 tasks of 4 kinds, on a real repository",
  repository: `https://github.com/${fullName}`,
  chain: "Arc testnet (5042002), settled through Circle's facilitator",
  escrow: `${EXPLORER}/address/${escrowAddress}`,
  github: separate ? "real issues, pull requests, CI runs and merges; issues and merges by the maintainer, bot records by a GitHub App, claims and pull requests by agent Apps" : "real issues, pull requests, CI runs and merges, all created by one account",
  identities: { maintainer: me, bot: botName, contributors: Object.fromEntries(CAST.map((p) => [p, actorName(p)])) },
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
