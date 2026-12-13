/**
 * A small GitHub for the simulation. Actors do what people and agents do on a
 * repo (open issues, comment, open and merge pull requests) and the world sends
 * the server the same signed webhooks GitHub would. The chain is a real local
 * node and the server is the real server; only GitHub is played by this file.
 */
import { keccak256, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { usdcAbi } from "../src/abi.js";
import { payFetch, signPayment } from "../src/client.js";
import { linkedIssues } from "../src/github.js";
import { bountyIdOf, fromBaseUnits } from "../src/ids.js";
import { STAGE_LABELS } from "../src/service.js";
import { b64decode, b64encode, HEADER_REQUIRED, HEADER_SIGNATURE, type PaymentRequirements } from "../src/x402.js";
import { setup } from "../test/helpers.js";

export const REPO = "journeyman-sim/widgets";
export const UNIT = 10n; // 0.00001 USDC in base units
const json = { "content-type": "application/json" };

export const taskBody = (o: { doneWhen?: string; scope?: string[]; role?: string } = {}) =>
  [...(o.role ? [`### Role`, ``, o.role, ``] : []), `### Goal`, ``, `Make the failing case pass.`, ``, `### Done when`, ``, o.doneWhen ?? "`npm test` passes.", ``, `### Files in scope`, ``, ...(o.scope ?? ["src/", "test/"]), ``, `### Out of scope`, ``, `CI config.`, ``, `### Size`, ``, `S (under an hour)`].join("\n");

export const prBody = (o: { issues: number[]; wallet?: string; by?: "agent" | "person" | null }) =>
  [
    o.issues.map((i) => `Fixes #${i}`).join(", "),
    ``,
    o.wallet ? `Payout: ${o.wallet}` : `Payout: 0x`,
    ``,
    `## Submitted by`,
    ``,
    `- [${o.by === "person" ? "x" : " "}] A person: @someone`,
    `- [${o.by === null ? " " : o.by === "person" ? " " : "x"}] An agent, operated by @operator (model/tool: sim)`,
  ].join("\n");

export class World {
  private n = 0;
  readonly http = new Map<string, number>();
  readonly clock: { now: number };
  funders: PrivateKeyAccount[] = [];
  /** The repository the actors work in. */
  repo: string = REPO;

  private constructor(
    readonly t: Awaited<ReturnType<typeof setup>>,
    clock: { now: number },
    readonly rng: () => number,
  ) {
    this.clock = clock;
  }

  static async create(port: number, rng: () => number, funders = 6) {
    const clock = { now: Date.now() };
    const t = await setup(port, { now: () => clock.now, maxActiveClaims: 2 });
    const w = new World(t, clock, rng);
    for (let i = 0; i < funders; i++) {
      const account = privateKeyToAccount(generatePrivateKey());
      const hash = await t.admin.writeContract({ address: t.usdc, abi: usdcAbi, functionName: "mint", args: [account.address, 1_000_000n] });
      await t.admin.waitForTransactionReceipt({ hash });
      w.funders.push(account);
    }
    return w;
  }

  /** A wallet that belongs to one named actor. */
  wallet(name: string): Hex {
    return privateKeyToAccount(keccak256(toHex(`sim-wallet:${name}`))).address;
  }

  private count(kind: string, status: number) {
    const key = `${kind} ${status}`;
    this.http.set(key, (this.http.get(key) ?? 0) + 1);
  }

  async hook(event: string, body: Record<string, unknown>, secret?: string) {
    const res = await this.t.webhook(event, { repository: { full_name: this.repo }, ...body }, secret);
    this.count("webhook", res.status);
    return res;
  }

  issue = (n: number) => this.t.github.issues.get(`${this.repo}#${n}`)!;
  pull = (n: number) => this.t.github.pulls.get(`${this.repo}#${n}`)!;
  record = (n: number) => this.t.store.get(bountyIdOf(this.repo, n));
  chain = (n: number) => this.t.escrow.read(bountyIdOf(this.repo, n));
  stage = (n: number) => this.issue(n).labels.filter((l) => (STAGE_LABELS as readonly string[]).includes(l));
  botComments = (n: number) => this.t.github.comments.filter((c) => c.number === n && c.repo === this.repo);
  amount = (units: number) => fromBaseUnits(BigInt(units) * UNIT);

  // ---- issues ----
  async openTask(body = taskBody(), title?: string) {
    const n = ++this.n;
    this.t.github.addIssue(this.repo, { number: n, title: title ?? `Task ${n}`, body, labels: ["bounty"] });
    await this.hook("issues", { action: "labeled", issue: { number: n }, label: { name: "bounty" } });
    return n;
  }
  async editIssue(n: number, body: string) {
    this.issue(n).body = body;
    await this.hook("issues", { action: "edited", issue: { number: n } });
  }
  async closeIssue(n: number, reason: "completed" | "not_planned") {
    this.issue(n).state = "closed";
    return this.hook("issues", { action: "closed", issue: { number: n, state_reason: reason } });
  }
  async reopenIssue(n: number) {
    this.issue(n).state = "open";
    return this.hook("issues", { action: "reopened", issue: { number: n } });
  }
  async comment(n: number, login: string, body: string): Promise<string> {
    const res = await this.hook("issue_comment", { action: "created", issue: { number: n }, comment: { body, user: { login, type: "User" } } });
    return ((await res.json()) as { result?: string }).result ?? "none";
  }

  // ---- money ----
  async fund(n: number, funder: PrivateKeyAccount, units: number) {
    const init = { method: "POST", headers: json, body: JSON.stringify({ repo: this.repo, issue: n, amount: this.amount(units) }) };
    const res = await payFetch("http://journeyman.local/fund", init, funder, { maxAmount: 1_000_000n, fetch: this.t.appFetch });
    this.count("fund", res.status);
    return res.status;
  }
  /** Pays less than the price that was quoted. */
  async underpay(n: number, funder: PrivateKeyAccount, units: number) {
    const init = { method: "POST", headers: json, body: JSON.stringify({ repo: this.repo, issue: n, amount: this.amount(units) }) };
    const first = await this.t.app.request("/fund", init);
    const { accepts } = b64decode(first.headers.get(HEADER_REQUIRED)!) as { accepts: PaymentRequirements[] };
    const cheap = await signPayment(funder, { ...accepts[0]!, amount: "1" });
    const res = await this.t.app.request("/fund", { ...init, headers: { ...json, [HEADER_SIGNATURE]: b64encode(cheap) } });
    this.count("fund", res.status);
    return res.status;
  }
  balance = (who: Hex) => this.t.balanceOf(who);

  // ---- pull requests ----
  /** `changes` (new file contents by path) is what a real repository would be given; the simulated one only needs the paths. */
  async openPull(author: string, o: { body: string; files?: string[]; base?: string; changes?: Record<string, string>; title?: string }) {
    const n = ++this.n;
    this.t.github.addPull(this.repo, { number: n, author, body: o.body, baseRef: o.base ?? "main" });
    this.t.github.files.set(`${this.repo}#${n}`, o.files ?? ["src/widget.ts", "test/widget.test.ts"]);
    await this.hook("pull_request", { action: "opened", pull_request: { number: n } });
    return n;
  }
  async editPull(n: number, editor: string, body: string) {
    const pr = this.pull(n);
    pr.body = body;
    pr.bodyEditor = editor;
    await this.hook("pull_request", { action: "edited", pull_request: { number: n } });
  }
  /** New commits on an open pull request. */
  async pushPull(n: number, files: string[], _changes?: Record<string, string>) {
    this.t.github.files.set(`${this.repo}#${n}`, files);
    await this.hook("pull_request", { action: "synchronize", pull_request: { number: n } });
  }
  async closePull(n: number) {
    this.pull(n).closed = true;
    await this.hook("pull_request", { action: "closed", pull_request: { number: n, merged: false } });
  }
  /** Merges, and like GitHub closes the linked issues. The two kinds of event arrive in no fixed order. */
  async mergePull(n: number, deliveries = 1) {
    const pr = this.pull(n);
    pr.merged = true;
    pr.closed = true;
    const events: (() => Promise<unknown>)[] = [];
    for (let i = 0; i < deliveries; i++) events.push(() => this.hook("pull_request", { action: "closed", pull_request: { number: n, merged: true } }));
    if (pr.baseRef === pr.defaultBranch) {
      for (const i of linkedIssues(pr.body)) {
        const issue = this.t.github.issues.get(`${this.repo}#${i}`);
        if (issue?.state === "open") {
          issue.state = "closed";
          events.push(() => this.hook("issues", { action: "closed", issue: { number: i, state_reason: "completed" } }));
        }
      }
    }
    events.sort(() => this.rng() - 0.5);
    await Promise.all(events.map((e) => e()));
  }

  /** Moves the clock and lets the server do its timed housekeeping. */
  async advance(ms: number) {
    this.clock.now += ms;
    return this.t.service.sweep();
  }
}
