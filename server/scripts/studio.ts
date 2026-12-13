/**
 * The studio: paste a GitHub issue, put USDC on it, read the proposals contributors
 * send back, assign one, and pay when you merge their pull request.
 * Chat on the left, the task board on the right.
 *
 *   npm run studio             local: a local chain and a stand-in GitHub. Nothing is posted.
 *   npm run studio -- --live   live: real comments and pull requests on your repository,
 *                              real USDC on Arc testnet, proposals and code written by a
 *                              model through the Claude Code CLI.
 *
 * Then open http://localhost:8787/#studio
 *
 * Live mode needs: the GitHub CLI signed in (`gh auth token`), testnet keys in
 * server/.testnet-keys.json (or KEYS_FILE), and `claude` on your PATH. If the
 * GitHub Apps from `npm run apps` are installed on the repository, the bot and the
 * contributors post as themselves; otherwise they post through your account.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { Octokit } from "@octokit/rest";
import type { Hono } from "hono";
import { keccak256, toHex, type Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { usdcAbi } from "../src/abi.js";
import { createApp } from "../src/app.js";
import { Attester } from "../src/attester.js";
import { chainFor, Escrow, makeClients } from "../src/chain.js";
import { payFetch } from "../src/client.js";
import { OctokitGitHub } from "../src/github.js";
import { botEmail, botLogin, findInstallation, installationToken, type AppCredentials } from "../src/github-app.js";
import { bountyIdOf, fromBaseUnits, toBaseUnits } from "../src/ids.js";
import { settings } from "../src/messages.js";
import { BountyService } from "../src/service.js";
import { CircleFacilitatorSettler } from "../src/settle/circle.js";
import { serveBoard } from "../src/static.js";
import { Store } from "../src/store.js";
import { HEADER_REQUIRED } from "../src/x402.js";
import { claude, hasClaude, PERSONAS, proposalPrompt, scriptedProposal, workPrompt, type Persona } from "../studio/agents.js";
import { KEYS, setup, startAnvil } from "../test/helpers.js";

const LIVE = process.argv.includes("--live");
const PORT = Number(process.env.PORT ?? 8787);
const BASE = `http://localhost:${PORT}`;
const PACE = Number(process.env.STEP_MS ?? 1800);
const json = { "content-type": "application/json" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${line}`);
const walletOf = (name: string): Hex => privateKeyToAccount(keccak256(toHex(`sim-wallet:${name}`))).address;

interface Proposal {
  by: string;
  style: string;
  text: string;
  url?: string;
}
interface Task {
  repo: string;
  issue: number;
  title: string;
  body: string;
  url: string;
  state: "new" | "funded" | "proposing" | "proposed" | "working" | "review" | "paid" | "failed";
  reward?: string;
  proposals: Proposal[];
  assignee?: string;
  pull?: { number: number; url: string; summary?: string };
  error?: string;
}

/** What differs between the local stand-in and the real thing. */
interface Driver {
  app: Hono;
  store: Store;
  sponsor: PrivateKeyAccount;
  banner: string[];
  readIssue(repo: string, issue: number): Promise<{ title: string; body: string; url: string }>;
  /** Opens a new issue on the repository, as you. */
  createIssue(repo: string, title: string, body: string): Promise<{ issue: number; url: string }>;
  /** The reward already in escrow for this issue, if an earlier session funded it. Makes sure the server knows the bounty. */
  funded(task: Task): Promise<string | null>;
  /** Marks the issue as a task and tells the server about it. */
  open(task: Task): Promise<void>;
  propose(task: Task, p: Persona): Promise<Proposal>;
  /** The maintainer assigns the task, and the contributor claims it. */
  assign(task: Task, p: Persona): Promise<void>;
  /** The contributor does the work and opens a pull request. */
  work(task: Task, p: Persona): Promise<NonNullable<Task["pull"]>>;
  merge(task: Task): Promise<void>;
  /** True once the pull request has been merged outside the studio. */
  mergedElsewhere?(task: Task): Promise<boolean>;
  stop(): void;
}

const driver = LIVE ? await live() : await local();
const tasks = new Map<string, Task>();
const key = (repo: string, issue: number) => `${repo}#${issue}`;
const caption = (line: string) => driver.store.log("caption", line);
const parseLink = (input: string) => {
  const m = /(?:github\.com\/)?([\w.-]+)\/([\w.-]+)(?:\/issues\/|#)(\d+)/.exec(input.trim());
  if (!m) throw new Error("Paste a link to a GitHub repository or to one of its issues, like https://github.com/owner/name or https://github.com/owner/name/issues/12");
  return { repo: `${m[1]}/${m[2]}`.toLowerCase(), issue: Number(m[3]) };
};
const find = (body: Record<string, unknown>) => {
  const task = tasks.get(key(String(body.repo), Number(body.issue)));
  if (!task) throw new Error("That task is not in the studio yet");
  return task;
};
const fail = (task: Task, err: unknown) => {
  task.state = "failed";
  task.error = err instanceof Error ? err.message : String(err);
  say(`${key(task.repo, task.issue)} failed: ${task.error}`);
};

const route = (path: string, fn: (body: Record<string, unknown>) => Promise<unknown>) =>
  driver.app.post(path, async (c) => {
    try {
      return c.json((await fn((await c.req.json().catch(() => ({}))) as Record<string, unknown>)) as object);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

driver.app.get("/studio/mode", (c) => c.json({ live: LIVE, contributors: PERSONAS.map(({ name, style }) => ({ name, style })) }));
driver.app.get("/studio/tasks", (c) => c.json([...tasks.values()]));
/** The open feed: funded tasks nobody has been assigned yet. This is what an agent polls to find work. */
driver.app.get("/api/tasks", (c) =>
  c.json([...tasks.values()].filter((t) => ["funded", "proposing", "proposed"].includes(t.state)).map((t) => ({ repo: t.repo, issue: t.issue, title: t.title, url: t.url, rewardUsdc: t.reward, proposals: t.proposals.length }))),
);

const parseRepo = (input: string) => {
  const m = /^(?:https?:\/\/)?(?:github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(input.trim());
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
};
/** A link to an issue puts that issue on the board. A link to a repository asks what the issue should say, then opens it. */
route("/studio/issue", async ({ link, repo: forRepo, text }) => {
  if (forRepo && text) {
    const name = parseRepo(String(forRepo));
    if (!name) throw new Error("That doesn't look like a GitHub repository");
    const [first = "", ...rest] = String(text).trim().split("\n");
    const title = first.trim().slice(0, 200);
    if (title.length < 4) throw new Error("Write the issue in a sentence or more. The first line becomes its title.");
    const body = rest.join("\n").trim();
    const made = await driver.createIssue(name, title, body);
    const task: Task = { repo: name, issue: made.issue, title, body, url: made.url, state: "new", proposals: [] };
    tasks.set(key(name, made.issue), task);
    say(`${key(name, made.issue)} opened: ${title}`);
    return task;
  }
  const repoOnly = parseRepo(String(link ?? ""));
  if (repoOnly) return { needsText: true, repo: repoOnly };
  const { repo, issue } = parseLink(String(link ?? ""));
  const existing = tasks.get(key(repo, issue));
  if (existing) return existing;
  const found = await driver.readIssue(repo, issue);
  const task: Task = { repo, issue, ...found, state: "new", proposals: [] };
  tasks.set(key(repo, issue), task);
  say(`${key(repo, issue)}: ${task.title}`);
  const already = await driver.funded(task);
  if (already) {
    task.reward = already;
    say(`${key(repo, issue)} already holds ${already} USDC in escrow; picking it up from there`);
    collect(task);
    return { ...task, resumed: true };
  }
  return task;
});

/** Puts the reward on the issue with one paid call, then asks the contributors for proposals. */
route("/studio/fund", async (body) => {
  const task = find(body);
  const amount = String(body.amount ?? "");
  if (!/^\d{1,2}(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0) throw new Error("Give the reward as a number of USDC, like 0.05");
  if (task.state !== "new") throw new Error("That task is already funded");
  await driver.open(task);
  const init = { method: "POST", headers: json, body: JSON.stringify({ repo: task.repo, issue: task.issue, amount }) };
  const quote = await fetch(`${BASE}/fund`, init);
  if (quote.status !== 402 || !quote.headers.get(HEADER_REQUIRED)) throw new Error(((await quote.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${quote.status}`);
  const paid = await payFetch(`${BASE}/fund`, init, driver.sponsor, { maxAmount: toBaseUnits(amount) });
  const receipt = (await paid.json()) as { fundTx?: string; error?: string };
  if (!paid.ok) throw new Error(receipt.error ?? `funding failed with ${paid.status}`);
  task.reward = amount;
  say(`${key(task.repo, task.issue)} funded with ${amount} USDC`);
  caption(`#${task.issue} is funded: ${amount} USDC locked in escrow, and listed for contributors`);
  collect(task);
  return { quoteStatus: quote.status, fundTx: receipt.fundTx, reward: amount };
});

/** Asks every contributor who has not proposed yet for a proposal. */
function collect(task: Task) {
  task.state = "proposing";
  task.error = undefined;
  let lastError = "";
  void Promise.all(
    PERSONAS.filter((p) => !task.proposals.some((x) => x.by === p.name)).map(async (p, i) => {
      await sleep(PACE * (i + 1));
      try {
        const proposal = await driver.propose(task, p);
        task.proposals.push(proposal);
        say(`${key(task.repo, task.issue)}: proposal from ${p.name}`);
        caption(`${p.name} proposes a way to do #${task.issue}`);
      } catch (err) {
        lastError = (err as Error).message;
        say(`${key(task.repo, task.issue)}: ${p.name} could not propose: ${lastError}`);
      }
    }),
  ).then(() => {
    if (task.state !== "proposing") return;
    if (task.proposals.length === 0) return fail(task, new Error(`No contributor could send a proposal. ${lastError}`));
    task.state = "proposed";
  });
}

function startWork(task: Task, persona: Persona) {
  task.state = "working";
  task.error = undefined;
  void driver
    .work(task, persona)
    .then((pull) => {
      task.pull = pull;
      task.state = "review";
      say(`${key(task.repo, task.issue)}: pull request #${pull.number} by ${persona.name}`);
      caption(`${persona.name} opens pull request #${pull.number} for #${task.issue}`);
    })
    .catch((err) => fail(task, err));
}

/** Picks a stopped task up where it stopped: more proposals, or the assigned contributor's work again. */
route("/studio/retry", async (body) => {
  const task = find(body);
  if (task.state !== "failed") throw new Error("That task has not stopped");
  const persona = PERSONAS.find((p) => p.name === task.assignee);
  if (persona && !task.pull) startWork(task, persona);
  else if (!persona) collect(task);
  else throw new Error("Nothing to retry");
  return { retrying: true };
});

/** You pick a proposal. That contributor gets the task and starts work. */
route("/studio/assign", async (body) => {
  const task = find(body);
  const persona = PERSONAS.find((p) => p.name === body.contributor);
  if (!persona || !task.proposals.some((p) => p.by === persona.name)) throw new Error("Pick one of the contributors who sent a proposal");
  if (task.assignee) throw new Error(`Already assigned to ${task.assignee}`);
  task.assignee = persona.name;
  task.state = "working";
  await driver.assign(task, persona);
  say(`${key(task.repo, task.issue)} assigned to ${persona.name}`);
  caption(`#${task.issue} is assigned to ${persona.name}, who starts work`);
  startWork(task, persona);
  return { assignee: persona.name };
});

const settle = (task: Task) => {
  task.state = "paid";
  say(`${key(task.repo, task.issue)}: merged and paid`);
  caption(`Pull request #${task.pull?.number} is merged, and ${task.reward} USDC leaves escrow for ${task.assignee}`);
};
route("/studio/merge", async (body) => {
  const task = find(body);
  if (task.state !== "review" || !task.pull) throw new Error("There is no pull request to merge yet");
  await driver.merge(task);
  settle(task);
  return { merged: true };
});
if (driver.mergedElsewhere) {
  setInterval(async () => {
    for (const task of tasks.values()) {
      if (task.state !== "review") continue;
      if (await driver.mergedElsewhere!(task).catch(() => false)) settle(task);
    }
  }, 15_000);
}

const built = serveBoard(driver.app);
const server = serve({ fetch: driver.app.fetch, port: PORT });
console.log(`\nStudio is up${built ? "" : "  (the page is not built: run `npm run build:web`)"}.\n\n  Open       ${BASE}/#studio\n${driver.banner.map((l) => `  ${l}`).join("\n")}\n`);
const stop = () => {
  server.close();
  driver.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

// ---- local: a local chain and a stand-in GitHub ------------------------------
async function local(): Promise<Driver> {
  const anvil = await startAnvil(8545);
  const t = await setup(8545, { requireTaskForm: false, maxActiveClaims: 10 });
  const sponsor = privateKeyToAccount(KEYS.requester);
  let pulls = 100;
  let issues = 0;
  const hook = (event: string, repo: string, body: Record<string, unknown>) => t.webhook(event, { repository: { full_name: repo }, ...body });
  return {
    app: t.app,
    store: t.store,
    sponsor,
    banner: ["Mode       local. GitHub is a stand-in: nothing is posted to github.com", "Proposals  scripted. Run with --live to have a model write them", `Sponsor    ${sponsor.address} holds ${fromBaseUnits(await t.balanceOf(sponsor.address))} test USDC on a local chain`],
    /** Reads the real issue when it is public, so the task has its real title. Writes nothing. */
    async readIssue(repo, issue) {
      const url = `https://github.com/${repo}/issues/${issue}`;
      try {
        const res = await fetch(`https://api.github.com/repos/${repo}/issues/${issue}`, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          const data = (await res.json()) as { title: string; body: string | null };
          return { title: data.title, body: data.body ?? "", url };
        }
      } catch {
        /* offline or private: fall through */
      }
      return { title: `Issue #${issue} in ${repo}`, body: "", url };
    },
    funded: async () => null,
    async createIssue(repo) {
      const issue = ++issues;
      return { issue, url: `https://github.com/${repo}/issues/${issue}` };
    },
    async open(task) {
      t.github.addIssue(task.repo, { number: task.issue, title: task.title, body: task.body, labels: ["bounty"] });
      await hook("issues", task.repo, { action: "labeled", issue: { number: task.issue }, label: { name: "bounty" } });
    },
    async propose(task, p) {
      await sleep(PACE);
      return { by: p.name, style: p.style, text: scriptedProposal(p, task.title) };
    },
    async assign(task, p) {
      await hook("issue_comment", task.repo, { action: "created", issue: { number: task.issue }, comment: { body: "/claim", user: { login: p.name, type: "User" } } });
    },
    async work(task, p) {
      await sleep(PACE * 3);
      const number = ++pulls;
      t.github.addPull(task.repo, { number, author: p.name, title: `Fix #${task.issue}: ${task.title}`, body: `Fixes #${task.issue}\n\nPayout: ${walletOf(p.name)}` });
      await hook("pull_request", task.repo, { action: "opened", pull_request: { number } });
      return { number, url: `https://github.com/${task.repo}/pull/${number}`, summary: "A scripted pull request. In live mode a model writes the change." };
    },
    async merge(task) {
      const pr = t.github.pulls.get(`${task.repo}#${task.pull!.number}`)!;
      pr.merged = true;
      pr.closed = true;
      await hook("pull_request", task.repo, { action: "closed", pull_request: { number: task.pull!.number, merged: true } });
      t.github.issues.get(`${task.repo}#${task.issue}`)!.state = "closed";
      await hook("issues", task.repo, { action: "closed", issue: { number: task.issue, state_reason: "completed" } });
    },
    stop: () => void anvil.kill(),
  };
}

// ---- live: your repository, Arc testnet, and a model doing the work ----------
async function live(): Promise<Driver> {
  const here = new URL("..", import.meta.url).pathname;
  const keysFile = process.env.KEYS_FILE ?? join(here, ".testnet-keys.json");
  if (!existsSync(keysFile)) (console.error(`No testnet keys at ${keysFile}. Set KEYS_FILE.`), process.exit(1));
  if (!hasClaude()) (console.error("Live mode needs the Claude Code CLI (`claude`) on your PATH to write proposals and code."), process.exit(1));
  // Fail now, not after an issue is funded, if the CLI cannot reach a model.
  await claude("Reply with the single word: ok", { cwd: tmpdir(), tools: "", maxTurns: 1, timeoutMs: 60_000 }).catch((err) => {
    console.error(`The Claude Code CLI is installed but could not answer:\n  ${(err as Error).message}\nRun \`claude\` once, sign in with /login, then start the studio again.`);
    process.exit(1);
  });
  const keys = JSON.parse(readFileSync(keysFile, "utf8")) as Record<string, Hex>;
  const token = process.env.GITHUB_TOKEN ?? execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
  const octokit = new Octokit({ auth: token });
  const me = (await octokit.users.getAuthenticated()).data.login;

  const RPC = "https://rpc.testnet.arc.io";
  const EXPLORER = "https://testnet.arcscan.app";
  const CHAIN_ID = 5042002;
  const USDC = "0x3600000000000000000000000000000000000000" as const;
  const escrowAddress = (process.env.ESCROW_ADDRESS ?? "0x0439de78cf41211128452e1e7cc71b305edc9c73") as Hex;
  const acct = { server: privateKeyToAccount(keys.deployer_server!), attester: privateKeyToAccount(keys.attester!), sponsor: privateKeyToAccount(keys.requester!) };
  const { publicClient, wallet } = makeClients(chainFor(CHAIN_ID, RPC, EXPLORER), acct.server);
  const escrow = new Escrow(publicClient, wallet, escrowAddress, USDC);
  // Kept on disk, so a restart does not forget which issues are funded.
  const store = new Store(process.env.STUDIO_DATA ?? join(here, "data", "studio-live.json"));
  settings.mention = false;

  // Identities. Each App acts only on repositories it is installed on; without one, your account speaks for it.
  const appsDir = join(here, ".apps");
  const apps = existsSync(appsDir) ? readdirSync(appsDir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(appsDir, f), "utf8")) as AppCredentials) : [];
  const botApp = apps.find((a) => a.key === "bot");
  const agentApps = apps.filter((a) => a.key.startsWith("agent-")).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  type Identity = { login: string; octokit: Octokit; token: string; name: string; email: string; own: boolean };
  const mine: Identity = { login: me, octokit, token, name: me, email: `${me}@users.noreply.github.com`, own: false };
  // App tokens last an hour, so an identity is rebuilt after 45 minutes.
  const FRESH_MS = 45 * 60_000;
  const identities = new Map<string, { id: Identity; at: number }>();
  const identityFor = async (app: AppCredentials | undefined, repo: string, cacheKey: string): Promise<Identity> => {
    const cached = identities.get(`${cacheKey}@${repo}`);
    if (cached && Date.now() - cached.at < FRESH_MS) return cached.id;
    let id = mine;
    if (app) {
      const [owner, name] = repo.split("/") as [string, string];
      const installationId = await findInstallation(app, owner, name).catch(() => null);
      if (installationId) {
        const t = await installationToken({ ...app, installationId });
        id = { login: botLogin(app), octokit: new Octokit({ auth: t }), token: t, name: botLogin(app), email: botEmail(app), own: true };
      }
    }
    identities.set(`${cacheKey}@${repo}`, { id, at: Date.now() });
    return id;
  };
  const contributor = (p: Persona, repo: string) => identityFor(agentApps[PERSONAS.indexOf(p) % Math.max(1, agentApps.length)], repo, p.name);
  /** When a contributor has no identity of its own, say who is really posting. */
  const signed = (id: Identity, p: Persona, text: string) => (id.own ? text : `**${p.name}** (demo contributor, posted through @${me}'s account)\n\n${text}`);

  // The server's own GitHub client is built per repository, so the bot can post as the App where it is installed.
  const clients = new Map<string, { client: OctokitGitHub; token: string }>();
  const clientFor = async (repo: string) => {
    const bot = await identityFor(botApp, repo, "bot");
    if (clients.get(repo)?.token !== bot.token) clients.set(repo, { client: new OctokitGitHub(bot.token, { graphql: false, login: bot.login }), token: bot.token });
    return clients.get(repo)!.client;
  };
  const github = new Proxy({} as OctokitGitHub, { get: (_t, prop: keyof OctokitGitHub) => async (repo: string, ...rest: unknown[]) => ((await clientFor(repo))[prop] as (...a: unknown[]) => unknown)(repo, ...rest) });

  const service = new BountyService(
    { escrow, settler: new CircleFacilitatorSettler(acct.server, { baseUrl: "https://api.circle.com/v1/facilitator/x402", chainId: CHAIN_ID }), attester: new Attester(acct.attester, CHAIN_ID, escrowAddress), github, store },
    { network: `eip155:${CHAIN_ID}`, usdc: USDC, payTo: acct.server.address, explorerUrl: EXPLORER, publicUrl: BASE, bountyLabel: "bounty", maxBountyUsdc: 50, defaultDeadlineHours: 168, autoSubmit: true, maxTimeoutSeconds: 12, requireTaskForm: false, maxActiveClaims: 10 },
  );
  const app = createApp({ service, store, webhookSecret: "unused: the studio delivers events itself", publicUrl: BASE, info: { network: `eip155:${CHAIN_ID}`, explorerUrl: EXPLORER, settler: "circle", bountyLabel: "bounty", escrow: escrowAddress }, fundRatePerMinute: 1000 });

  // One working copy per repository, where the model reads and writes.
  const clones = new Map<string, string>();
  const cloneOf = (repo: string) => {
    if (!clones.has(repo)) {
      const dir = mkdtempSync(join(tmpdir(), "journeyman-studio-"));
      execFileSync("git", ["clone", "-q", `https://x-access-token:${token}@github.com/${repo}.git`, dir], { stdio: ["ignore", "pipe", "pipe"] });
      clones.set(repo, dir);
    }
    return clones.get(repo)!;
  };
  const git = (repo: string, ...a: string[]) => execFileSync("git", a, { cwd: cloneOf(repo), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const split = (repo: string) => ({ owner: repo.split("/")[0]!, repo: repo.split("/")[1]! });
  /** The model edits the working copy, so one contributor works in it at a time. */
  let busy: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(fn: () => Promise<T>) => {
    const next = busy.then(fn, fn);
    busy = next.catch(() => {});
    return next;
  };

  const balance = (who: Hex) => publicClient.readContract({ address: USDC, abi: usdcAbi, functionName: "balanceOf", args: [who] });
  return {
    app,
    store,
    sponsor: acct.sponsor,
    banner: [
      `Mode       LIVE. Comments and pull requests are posted to the repository of the issue you paste, as ${me} or the installed Apps`,
      "Chain      Arc testnet, settled by Circle's x402 facilitator",
      "Model      the Claude Code CLI writes each proposal and the assigned contributor's change",
      `Sponsor    ${acct.sponsor.address} holds ${fromBaseUnits(await balance(acct.sponsor.address))} USDC; server wallet holds ${fromBaseUnits(await balance(acct.server.address))} for gas`,
    ],
    async readIssue(repo, issue) {
      const { data } = await octokit.issues.get({ ...split(repo), issue_number: issue });
      if (data.pull_request) throw new Error("That link is a pull request. Paste an issue.");
      if (data.state !== "open") throw new Error("That issue is closed. Paste an open one.");
      if (!(await octokit.repos.get(split(repo))).data.permissions?.push) throw new Error(`You need write access to ${repo} to run it through the studio`);
      return { title: data.title, body: data.body ?? "", url: data.html_url };
    },
    async funded(task) {
      const bountyId = bountyIdOf(task.repo, task.issue);
      const onchain = await escrow.read(bountyId);
      if (onchain.status !== "funded") return null;
      const amount = fromBaseUnits(onchain.amount);
      if (!store.get(bountyId)) store.upsert({ bountyId, repo: task.repo, issue: task.issue, title: task.title, issueUrl: task.url, status: "funded", amount, funder: onchain.funder, deadline: onchain.deadline });
      return amount;
    },
    async createIssue(repo, title, body) {
      if (!(await octokit.repos.get(split(repo))).data.permissions?.push) throw new Error(`You need write access to ${repo} to open issues through the studio`);
      const { data } = await octokit.issues.create({ ...split(repo), title, body });
      return { issue: data.number, url: data.html_url };
    },
    async open(task) {
      const r = split(task.repo);
      await octokit.issues.getLabel({ ...r, name: "bounty" }).catch(() => octokit.issues.createLabel({ ...r, name: "bounty", color: "0e8a16", description: "A task with a USDC reward" }));
      await octokit.issues.addLabels({ ...r, issue_number: task.issue, labels: ["bounty"] });
      await service.onIssueLabeled(task.repo, task.issue);
    },
    async propose(task, p) {
      const files = git(task.repo, "ls-files").split("\n");
      const text = await claude(proposalPrompt(p, { ...task, files }), { cwd: cloneOf(task.repo), tools: "Read", maxTurns: 10 });
      const id = await contributor(p, task.repo);
      const { data } = await id.octokit.issues.createComment({ ...split(task.repo), issue_number: task.issue, body: signed(id, p, text) });
      return { by: p.name, style: p.style, text, url: data.html_url };
    },
    async assign(task, p) {
      const id = await contributor(p, task.repo);
      await octokit.issues.createComment({ ...split(task.repo), issue_number: task.issue, body: `Assigned to ${id.own ? `\`${id.login}\`` : `**${p.name}**`}. Their proposal is the one I'm going with.` });
      await id.octokit.issues.createComment({ ...split(task.repo), issue_number: task.issue, body: id.own ? "/claim" : `/claim\n\n**${p.name}** (demo contributor, posted through @${me}'s account)` });
      await service.onComment(task.repo, task.issue, id.own ? id.login : p.name, "/claim");
    },
    work: (task, p) =>
      oneAtATime(async () => {
        const id = await contributor(p, task.repo);
        const r = split(task.repo);
        const base = (await octokit.repos.get(r)).data.default_branch;
        const branch = `journeyman/${p.name}-${task.issue}-${Date.now().toString(36)}`;
        git(task.repo, "fetch", "-q", "origin", base);
        git(task.repo, "checkout", "-q", "-B", branch, `origin/${base}`);
        const proposal = task.proposals.find((x) => x.by === p.name)!.text;
        const summary = await claude(workPrompt(p, { ...task, proposal }), { cwd: cloneOf(task.repo), tools: "Read,Edit,Write", edit: true, maxTurns: 40, timeoutMs: 600_000 });
        git(task.repo, "add", "-A");
        if (git(task.repo, "status", "--porcelain") === "") throw new Error(`${p.name} finished without changing any file`);
        git(task.repo, "-c", `user.name=${id.name}`, "-c", `user.email=${id.email}`, "commit", "-q", "-m", `Fix #${task.issue}: ${task.title}`);
        git(task.repo, "push", "-q", `https://x-access-token:${id.token}@github.com/${task.repo}.git`, branch);
        const body = [`Fixes #${task.issue}`, ``, `Payout: ${walletOf(p.name)}`, ``, `## What changed`, ``, summary, ``, `## Submitted by`, ``, `- [ ] A person:`, `- [x] An agent, operated by @${me} (contributor \`${p.name}\`, a model working through the Claude Code CLI)`].join("\n");
        const { data } = await id.octokit.pulls.create({ ...r, title: `Fix #${task.issue}: ${task.title}`, head: branch, base, body });
        await service.onPullChanged(task.repo, data.number);
        return { number: data.number, url: data.html_url, summary };
      }),
    async merge(task) {
      await octokit.pulls.merge({ ...split(task.repo), pull_number: task.pull!.number, merge_method: "squash" });
      await Promise.all([service.onPullMerged(task.repo, task.pull!.number), service.onIssueClosed(task.repo, task.issue, "completed")]);
    },
    async mergedElsewhere(task) {
      const { data } = await octokit.pulls.get({ ...split(task.repo), pull_number: task.pull!.number });
      if (!data.merged) return false;
      await Promise.all([service.onPullMerged(task.repo, task.pull!.number), service.onIssueClosed(task.repo, task.issue, "completed")]);
      return true;
    },
    stop: () => {},
  };
}
