import type { Attester } from "./attester.js";
import type { Escrow } from "./chain.js";
import type { GitHubClient, PullInfo } from "./github.js";
import { linkedIssues, payoutWallet } from "./github.js";
import { bountyIdOf, fromBaseUnits, toBaseUnits } from "./ids.js";
import * as say from "./messages.js";
import type { Settler } from "./settle/types.js";
import type { BountyRecord, Store } from "./store.js";
import { outsideScope, parseCommand, parseTask, submittedBy } from "./task.js";
import { assertMatches, PaymentError, type PaymentPayload, type PaymentRequirements } from "./x402.js";

export interface ServiceOptions {
  network: string; // CAIP-2
  usdc: `0x${string}`;
  payTo: `0x${string}`;
  explorerUrl: string;
  publicUrl: string;
  bountyLabel: string;
  maxBountyUsdc: number;
  defaultDeadlineHours: number;
  autoSubmit: boolean;
  /** Seconds a signed payment may take to settle. Circle's `exact` scheme uses 12. */
  maxTimeoutSeconds: number;
  /** Smallest reward and the amount the bot suggests, in USDC. */
  taskUnitUsdc?: string;
  claimHours?: number;
  maxActiveClaims?: number;
  closeGraceSeconds?: number;
  requireTaskForm?: boolean;
  /** Clock for claims and grace periods (ms). Tests and the simulation move it. */
  now?: () => number;
}

export interface FundRequest {
  repo: string;
  issue: number;
  amount: string; // USDC, human units, e.g. "10"
  deadlineHours?: number;
}

export class RequestError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 422,
    message: string,
  ) {
    super(message);
  }
}

/** The labels that say where a task is. An issue carries at most one of them. */
export const STAGE_LABELS = ["funded", "claimed", "in-review", "paid", "refunded"] as const;
export type Stage = (typeof STAGE_LABELS)[number];
export const NEEDS_INFO_LABEL = "needs-info";

export type ClaimResult = "claimed" | "unclaimed" | "already_yours" | "taken" | "used" | "too_many" | "not_funded" | "not_open" | "ignored";

/** The whole lifecycle: task check, fund, claim, review, release, refund. */
export class BountyService {
  private readonly inFlight = new Set<string>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly unit: string;
  private readonly claimMs: number;
  private readonly maxClaims: number;
  private readonly graceMs: number;
  private readonly requireForm: boolean;

  constructor(
    private readonly deps: { escrow: Escrow; settler: Settler; attester: Attester; github: GitHubClient; store: Store },
    private readonly opts: ServiceOptions,
  ) {
    this.unit = opts.taskUnitUsdc ?? "0.00001";
    this.claimMs = (opts.claimHours ?? 24) * 3_600_000;
    this.maxClaims = opts.maxActiveClaims ?? 2;
    this.graceMs = (opts.closeGraceSeconds ?? 120) * 1000;
    this.requireForm = opts.requireTaskForm ?? true;
  }

  tx = (hash: string) => `${this.opts.explorerUrl.replace(/\/$/, "")}/tx/${hash}`;
  private now = () => (this.opts.now ?? Date.now)();

  /** Events for one bounty are handled one at a time, in the order they arrive. */
  private lock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const run = (this.locks.get(key) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    this.locks.set(key, tail);
    void tail.then(() => {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    });
    return run;
  }

  private activeClaim(record: BountyRecord) {
    return record.claim && record.claim.expiresAt > this.now() ? record.claim : undefined;
  }

  stageOf(record: BountyRecord): Stage | null {
    if (record.status === "released") return "paid";
    if (record.status === "refunded") return "refunded";
    if (record.status === "in_review") return "in-review";
    if (record.status === "funded") return this.activeClaim(record) ? "claimed" : "funded";
    return null;
  }

  /** Makes the issue's stage label match the record. */
  private async syncLabels(record: BountyRecord) {
    const issue = await this.deps.github.getIssue(record.repo, record.issue);
    if (!issue) return;
    const want = this.stageOf(record);
    for (const label of STAGE_LABELS) {
      if (label !== want && issue.labels.includes(label)) await this.deps.github.removeLabel(record.repo, record.issue, label);
    }
    if (want && !issue.labels.includes(want)) await this.deps.github.addLabel(record.repo, record.issue, want);
  }

  // ---- funding -----------------------------------------------------------

  /** Validates the request and returns what the buyer has to pay. Throws RequestError. */
  async quote(req: FundRequest): Promise<{ bountyId: `0x${string}`; requirements: PaymentRequirements; title: string; issueUrl: string }> {
    const amountNumber = Number(req.amount);
    if (!Number.isFinite(amountNumber) || amountNumber <= 0) throw new RequestError(400, "amount must be a positive number of USDC");
    if (amountNumber > this.opts.maxBountyUsdc) throw new RequestError(422, `amount is above the ${this.opts.maxBountyUsdc} USDC cap`);
    if (toBaseUnits(req.amount) < toBaseUnits(this.unit)) throw new RequestError(422, `amount is below the ${this.unit} USDC minimum`);

    const issue = await this.deps.github.getIssue(req.repo, req.issue);
    if (!issue) throw new RequestError(404, `issue ${req.repo}#${req.issue} not found`);
    if (issue.state !== "open") throw new RequestError(409, "issue is closed");
    if (!issue.labels.includes(this.opts.bountyLabel)) throw new RequestError(409, `issue does not carry the "${this.opts.bountyLabel}" label`);
    if (issue.labels.includes(NEEDS_INFO_LABEL)) throw new RequestError(409, `issue is marked "${NEEDS_INFO_LABEL}": the task description is incomplete`);

    const bountyId = bountyIdOf(req.repo, req.issue);
    const onchain = await this.deps.escrow.read(bountyId);
    if (onchain.status !== "none") throw new RequestError(409, `this issue already has a bounty (${onchain.status})`);

    return {
      bountyId,
      title: issue.title,
      issueUrl: issue.url,
      requirements: {
        scheme: "exact",
        network: this.opts.network,
        amount: toBaseUnits(req.amount).toString(),
        asset: this.opts.usdc,
        payTo: this.opts.payTo,
        maxTimeoutSeconds: this.opts.maxTimeoutSeconds,
        extra: { name: "USDC", version: "2", assetTransferMethod: "eip3009" },
      },
    };
  }

  /** Settles the buyer's payment, then locks it in escrow. */
  async fund(req: FundRequest, payload: PaymentPayload) {
    const { bountyId, requirements, title, issueUrl } = await this.quote(req);
    assertMatches(payload, requirements, Math.floor(Date.now() / 1000));

    if (this.inFlight.has(bountyId)) throw new RequestError(409, "a payment for this issue is already being processed");
    this.inFlight.add(bountyId);
    try {
      const settled = await this.deps.settler.settle(payload, requirements);
      if (!settled.success || !settled.transaction) {
        this.deps.store.log("settle_failed", `${req.repo}#${req.issue}: ${settled.errorReason ?? "unknown"}`, { bountyId });
        throw new PaymentError(settled.errorReason ?? "settlement failed");
      }

      const payer = settled.payer ?? payload.payload.authorization.from;
      const amount = BigInt(requirements.amount);
      const deadline = Math.floor(Date.now() / 1000) + Math.round((req.deadlineHours ?? this.opts.defaultDeadlineHours) * 3600);

      let fundTx: `0x${string}`;
      try {
        fundTx = await this.deps.escrow.fund(bountyId, payer, amount, deadline);
      } catch (err) {
        // The server is holding the buyer's money at this point. Send it straight back.
        const back = await this.deps.escrow.transferUsdc(payer, amount);
        this.deps.store.log("fund_failed_refunded", `${req.repo}#${req.issue}: escrow call failed, payment returned`, { bountyId, tx: back });
        throw new RequestError(409, `could not lock the bounty; payment returned in ${back}`);
      }

      const record = this.deps.store.upsert({
        bountyId,
        repo: req.repo,
        issue: req.issue,
        title,
        issueUrl,
        status: "funded",
        amount: fromBaseUnits(amount),
        funder: payer,
        deadline,
        settleTx: settled.transaction,
        fundTx,
      });
      this.deps.store.log("funded", `${req.repo}#${req.issue} funded with ${record.amount} USDC`, { bountyId, tx: fundTx });

      await this.syncLabels(record);
      await this.deps.github.comment(req.repo, req.issue, say.funded({ amount: record.amount!, fundTx: this.tx(fundTx), funder: payer, deadline, issue: req.issue, claimHours: this.claimMs / 3_600_000 }));

      return { record, settleTx: settled.transaction, fundTx, payer };
    } finally {
      this.inFlight.delete(bountyId);
    }
  }

  // ---- the task itself ---------------------------------------------------

  /** An issue got the bounty label, or was edited: is it a task someone can finish? */
  async onIssueLabeled(repo: string, issue: number) {
    return this.lock(bountyIdOf(repo, issue), async () => {
      const info = await this.deps.github.getIssue(repo, issue);
      if (!info || !info.labels.includes(this.opts.bountyLabel)) return;
      const bountyId = bountyIdOf(repo, issue);
      const existing = this.deps.store.get(bountyId);
      if (existing && existing.status !== "open") return; // money is already in; the task is fixed

      const task = parseTask(info.body);
      this.deps.store.upsert({ bountyId, repo, issue, title: info.title, issueUrl: info.url, status: "open", size: task.size ?? undefined, role: task.role ?? undefined, severity: task.severity ?? undefined });
      if (!existing) this.deps.store.log("opened", `${repo}#${issue} is open for funding`, { bountyId });

      if (this.requireForm && task.missing.length > 0) {
        if (!info.labels.includes(NEEDS_INFO_LABEL)) {
          await this.deps.github.addLabel(repo, issue, NEEDS_INFO_LABEL);
          this.deps.store.log("needs_info", `${repo}#${issue}: missing ${task.missing.join(", ")}`, { bountyId });
        }
        await this.deps.github.upsertComment(repo, issue, say.marker("task"), say.notReady(task.missing));
        return;
      }
      if (info.labels.includes(NEEDS_INFO_LABEL)) await this.deps.github.removeLabel(repo, issue, NEEDS_INFO_LABEL);
      await this.deps.github.upsertComment(repo, issue, say.marker("task"), say.openForFunding({ publicUrl: this.opts.publicUrl, repo, issue, unit: this.unit, size: task.size }));
    });
  }

  onIssueEdited(repo: string, issue: number) {
    return this.onIssueLabeled(repo, issue);
  }

  // ---- claims ------------------------------------------------------------

  /** A comment on an issue. Only "/claim" and "/unclaim" mean anything to the bot. */
  async onComment(repo: string, issue: number, login: string, body: string): Promise<ClaimResult> {
    const command = parseCommand(body);
    if (!command) return "ignored";
    const who = login.toLowerCase();
    const bountyId = bountyIdOf(repo, issue);

    return this.lock(bountyId, async () => {
      const record = this.deps.store.get(bountyId);
      if (!record || record.status === "open") return "not_funded";
      if (record.status !== "funded") return "not_open";
      const active = this.activeClaim(record);
      const post = (o: Parameters<typeof say.claimStatus>[0]) => this.deps.github.upsertComment(repo, issue, say.marker("claim"), say.claimStatus(o));

      if (command === "unclaim") {
        if (active?.by !== who) return "ignored";
        const next = this.deps.store.patch(bountyId, { claim: undefined })!;
        this.deps.store.log("unclaimed", `${repo}#${issue}: @${who} released the claim`, { bountyId });
        await this.syncLabels(next);
        await post({ released: who });
        return "unclaimed";
      }

      if (active) return active.by === who ? "already_yours" : "taken";
      if ((record.claimants ?? []).includes(who)) {
        await post({ note: `${say.at(who)}: one claim per person per issue. You can still open a pull request.` });
        return "used";
      }
      const holding = this.deps.store.list().filter((b) => b.status === "funded" && this.activeClaim(b)?.by === who).length;
      if (holding >= this.maxClaims) {
        await post({ note: `${say.at(who)}: you already hold ${holding} claims. Finish or release one first.` });
        return "too_many";
      }

      const now = this.now();
      const next = this.deps.store.patch(bountyId, { claim: { by: who, at: now, expiresAt: now + this.claimMs }, claimants: [...(record.claimants ?? []), who] })!;
      this.deps.store.log("claimed", `${repo}#${issue}: claimed by @${who}`, { bountyId });
      await this.syncLabels(next);
      await post({ by: who, expiresAt: next.claim!.expiresAt });
      return "claimed";
    });
  }

  // ---- pull requests -----------------------------------------------------

  /** A pull request was opened, reopened, edited or pushed to: track it and post the task check. */
  async onPullChanged(repo: string, prNumber: number) {
    const pr = await this.deps.github.getPull(repo, prNumber);
    if (!pr) return;
    // An edit after the merge is how an author fixes a payout that was put on hold.
    if (pr.merged) return void (await this.onPullMerged(repo, prNumber));
    if (pr.closed) return;

    const wallet = payoutWallet(pr.body);
    const tasks: say.CheckTask[] = [];
    let files: string[] | undefined;

    for (const issue of linkedIssues(pr.body)) {
      const bountyId = bountyIdOf(repo, issue);
      await this.lock(bountyId, async () => {
        const record = this.deps.store.get(bountyId);
        if (!record) return; // not a task
        const info = await this.deps.github.getIssue(repo, issue);
        const scope = parseTask(info?.body ?? "").scope;
        files ??= await this.deps.github.getPullFiles(repo, pr.number);
        const state = record.status === "released" ? "paid" : record.status === "refunded" ? "refunded" : record.status === "open" ? "unfunded" : "funded";
        tasks.push({ issue, state, amount: record.amount, scopeListed: scope.length > 0, outside: outsideScope(files, scope) });
        if (state !== "funded") return;

        const prs = (record.prs ?? []).filter((p) => p.number !== pr.number);
        const isNew = prs.length === (record.prs ?? []).length;
        prs.push({ number: pr.number, author: pr.author, url: pr.url, wallet: wallet ?? undefined });
        prs.sort((a, b) => a.number - b.number);
        const first = prs[0]!;
        const next = this.deps.store.patch(bountyId, { status: "in_review", prs, pr: first.number, prUrl: first.url, worker: first.wallet })!;
        if (isNew) this.deps.store.log("in_review", `${repo}#${issue}: pull request #${pr.number} by ${pr.author}`, { bountyId });
        await this.syncLabels(next);
      });
    }

    if (tasks.length === 0) return;
    await this.deps.github.upsertComment(
      repo,
      pr.number,
      say.marker("check"),
      say.pullCheck({ tasks, wallet, submittedBy: submittedBy(pr.body), editedBy: pr.bodyEditor && pr.bodyEditor !== pr.author ? pr.bodyEditor : null, files: files?.length ?? 0 }),
    );
  }

  /** Kept for callers that predate onPullChanged. */
  onPullOpened(repo: string, prNumber: number) {
    return this.onPullChanged(repo, prNumber);
  }

  /** A pull request was closed without merging: the task goes back to open if nothing else is in review. */
  async onPullClosed(repo: string, prNumber: number) {
    for (const record of this.deps.store.list()) {
      if (record.repo !== repo || !record.prs?.some((p) => p.number === prNumber)) continue;
      await this.lock(record.bountyId, async () => {
        const current = this.deps.store.get(record.bountyId);
        if (!current || current.status !== "in_review") return;
        const prs = (current.prs ?? []).filter((p) => p.number !== prNumber);
        const first = prs[0];
        const next = this.deps.store.patch(record.bountyId, { prs, status: first ? "in_review" : "funded", pr: first?.number, prUrl: first?.url, worker: first?.wallet })!;
        this.deps.store.log("pr_closed", `${repo}#${current.issue}: pull request #${prNumber} closed without merging`, { bountyId: record.bountyId });
        await this.syncLabels(next);
      });
    }
  }

  /** A pull request was merged: sign the release, and submit it if configured to. */
  async onPullMerged(repo: string, prNumber: number) {
    // Re-read from the API rather than trusting the webhook body.
    const pr = await this.deps.github.getPull(repo, prNumber);
    if (!pr || !pr.merged) return [];
    if (pr.baseRef !== pr.defaultBranch) {
      await this.onPullClosed(repo, prNumber); // merged somewhere that doesn't count
      return [];
    }

    const results: { issue: number; signature: `0x${string}`; payoutTx?: `0x${string}` }[] = [];
    for (const issue of linkedIssues(pr.body)) {
      const result = await this.lock(bountyIdOf(repo, issue), () => this.releaseFor(repo, issue, pr));
      if (result) results.push(result);
    }
    return results;
  }

  private async releaseFor(repo: string, issue: number, pr: PullInfo) {
    const bountyId = bountyIdOf(repo, issue);
    const onchain = await this.deps.escrow.read(bountyId);
    if (onchain.status !== "funded") return undefined;
    // Once a release is signed for one pull request, no other pull request can get a second one.
    const before = this.deps.store.get(bountyId);
    if (before?.releaseSignature && before.pr !== pr.number) return undefined;

    const hold = async (reason: "no_wallet" | "edited", message: string) => {
      this.deps.store.patch(bountyId, { held: reason, pr: pr.number, prUrl: pr.url });
      if (before?.held !== reason) this.deps.store.log("release_held", `${repo}#${issue}: ${message}`, { bountyId });
      await this.deps.github.upsertComment(repo, pr.number, say.marker(`payout-${issue}`), say.held({ issue, reason, editor: pr.bodyEditor ?? undefined }));
      return undefined;
    };
    // The wallet comes from the description. Only the author's own words count,
    // so nobody with edit rights can redirect the payout.
    if (pr.bodyEditor && pr.bodyEditor !== pr.author) return hold("edited", `description edited by ${pr.bodyEditor}`);
    const worker = payoutWallet(pr.body);
    if (!worker) return hold("no_wallet", `no payout wallet in pull request #${pr.number}`);

    const signature = before?.releaseSignature ?? (await this.deps.attester.signRelease(bountyId, worker, pr.number));
    this.deps.store.patch(bountyId, { pr: pr.number, prUrl: pr.url, worker, paidTo: pr.author, releaseSignature: signature, held: undefined });
    if (!before?.releaseSignature) this.deps.store.log("release_signed", `${repo}#${issue}: release signed for ${worker}`, { bountyId });

    let payoutTx: `0x${string}` | undefined;
    if (this.opts.autoSubmit) {
      payoutTx = await this.deps.escrow.release(bountyId, worker, pr.number, signature);
      await this.finishRelease(bountyId, payoutTx);
    } else {
      await this.deps.github.upsertComment(repo, pr.number, say.marker(`payout-${issue}`), say.signedRelease({ issue, bountyId, worker, pr: pr.number, signature }));
    }
    return { issue, signature, payoutTx };
  }

  /** Called after a release lands on chain, whoever submitted it. */
  markReleased(bountyId: `0x${string}`, payoutTx: `0x${string}`) {
    return this.lock(bountyId, () => this.finishRelease(bountyId, payoutTx));
  }

  private async finishRelease(bountyId: `0x${string}`, payoutTx: `0x${string}`) {
    const record = this.deps.store.get(bountyId);
    if (!record || record.status === "released") return;
    const losers = (record.prs ?? []).filter((p) => p.number !== record.pr);
    const next = this.deps.store.patch(bountyId, { status: "released", payoutTx, prs: [], claim: undefined, closedAt: undefined })!;
    this.deps.store.log("released", `${record.repo}#${record.issue}: ${record.amount} USDC paid to ${record.worker}`, { bountyId, tx: payoutTx });
    await this.deps.github.comment(record.repo, record.issue, say.paid({ amount: record.amount!, worker: record.worker!, pr: record.pr!, tx: this.tx(payoutTx) }));
    await this.syncLabels(next);
    await this.deps.github.closeIssue(record.repo, record.issue);
    for (const p of losers) await this.deps.github.upsertComment(record.repo, p.number, say.marker("check"), say.superseded({ issue: record.issue, pr: record.pr! }));
  }

  // ---- closing and refunds -----------------------------------------------

  /**
   * An issue was closed. "Not planned" refunds at once. "Completed" is what a merge
   * produces, and it can arrive before the merge event does, so it only starts a
   * grace period; sweep() refunds if no payout follows.
   */
  async onIssueClosed(repo: string, issue: number, reason: string | null = "not_planned") {
    const bountyId = bountyIdOf(repo, issue);
    return this.lock(bountyId, async () => {
      const record = this.deps.store.get(bountyId);
      if (record?.status === "open") {
        this.deps.store.remove(bountyId);
        this.deps.store.log("withdrawn", `${repo}#${issue}: closed before it was funded`, { bountyId });
        return undefined;
      }
      const onchain = await this.deps.escrow.read(bountyId);
      if (onchain.status !== "funded") return undefined;
      // A merge may be closing this issue right now; the release path owns that case.
      if (record?.releaseSignature) return undefined;
      if (reason === "completed") {
        // A merged pull request is waiting on its author for a wallet: leave the money for them.
        if (record?.held) return undefined;
        this.deps.store.patch(bountyId, { closedAt: this.now() });
        return undefined;
      }
      return this.refund(bountyId, repo, issue, onchain);
    });
  }

  async onIssueReopened(repo: string, issue: number) {
    this.deps.store.patch(bountyIdOf(repo, issue), { closedAt: undefined });
  }

  private async refund(bountyId: `0x${string}`, repo: string, issue: number, onchain: { funder: `0x${string}`; amount: bigint }) {
    const signature = await this.deps.attester.signRefund(bountyId);
    this.deps.store.patch(bountyId, { refundSignature: signature });
    const tx = await this.deps.escrow.refund(bountyId, signature);
    const record = this.deps.store.patch(bountyId, { status: "refunded", payoutTx: tx, prs: [], claim: undefined, closedAt: undefined });
    const amount = record?.amount ?? fromBaseUnits(onchain.amount);
    this.deps.store.log("refunded", `${repo}#${issue}: bounty returned to ${onchain.funder}`, { bountyId, tx });
    if (record) await this.syncLabels(record);
    await this.deps.github.comment(repo, issue, say.refunded({ amount, funder: onchain.funder, tx: this.tx(tx) }));
    return tx;
  }

  /** Time-based housekeeping: expire claims, and refund issues closed with nothing merged. Safe to call often. */
  async sweep() {
    const now = this.now();
    const done = { claimsExpired: 0, refunded: 0 };
    for (const snapshot of this.deps.store.list()) {
      const { bountyId, repo, issue } = snapshot;
      if (snapshot.status === "funded" && snapshot.claim && snapshot.claim.expiresAt <= now) {
        await this.lock(bountyId, async () => {
          const record = this.deps.store.get(bountyId);
          if (!record?.claim || record.claim.expiresAt > this.now()) return;
          const by = record.claim.by;
          const next = this.deps.store.patch(bountyId, { claim: undefined })!;
          this.deps.store.log("claim_expired", `${repo}#${issue}: claim by @${by} expired`, { bountyId });
          if (next.status === "funded") {
            await this.syncLabels(next);
            await this.deps.github.upsertComment(repo, issue, say.marker("claim"), say.claimStatus({ expired: by }));
          }
          done.claimsExpired++;
        });
      }
      if ((snapshot.status === "funded" || snapshot.status === "in_review") && snapshot.closedAt && now - snapshot.closedAt >= this.graceMs) {
        await this.lock(bountyId, async () => {
          const record = this.deps.store.get(bountyId);
          if (!record?.closedAt || record.releaseSignature || record.held) return;
          const info = await this.deps.github.getIssue(repo, issue);
          if (info?.state !== "closed") return void this.deps.store.patch(bountyId, { closedAt: undefined });
          const onchain = await this.deps.escrow.read(bountyId);
          if (onchain.status !== "funded") return void this.deps.store.patch(bountyId, { closedAt: undefined });
          await this.refund(bountyId, repo, issue, onchain);
          done.refunded++;
        });
      }
    }
    return done;
  }
}
