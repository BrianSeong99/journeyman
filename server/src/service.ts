import type { Attester } from "./attester.js";
import type { Escrow } from "./chain.js";
import type { GitHubClient } from "./github.js";
import { linkedIssues, payoutWallet } from "./github.js";
import { bountyIdOf, fromBaseUnits, toBaseUnits } from "./ids.js";
import type { Settler } from "./settle/types.js";
import type { Store } from "./store.js";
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

const FUNDED_LABEL = "funded";

/** The whole lifecycle: quote, fund, mark in review, release, refund. */
export class BountyService {
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly deps: { escrow: Escrow; settler: Settler; attester: Attester; github: GitHubClient; store: Store },
    private readonly opts: ServiceOptions,
  ) {}

  tx = (hash: string) => `${this.opts.explorerUrl.replace(/\/$/, "")}/tx/${hash}`;

  // ---- funding -----------------------------------------------------------

  /** Validates the request and returns what the buyer has to pay. Throws RequestError. */
  async quote(req: FundRequest): Promise<{ bountyId: `0x${string}`; requirements: PaymentRequirements; title: string; issueUrl: string }> {
    const amountNumber = Number(req.amount);
    if (!Number.isFinite(amountNumber) || amountNumber <= 0) throw new RequestError(400, "amount must be a positive number of USDC");
    if (amountNumber > this.opts.maxBountyUsdc) throw new RequestError(422, `amount is above the ${this.opts.maxBountyUsdc} USDC cap`);

    const issue = await this.deps.github.getIssue(req.repo, req.issue);
    if (!issue) throw new RequestError(404, `issue ${req.repo}#${req.issue} not found`);
    if (issue.state !== "open") throw new RequestError(409, "issue is closed");
    if (!issue.labels.includes(this.opts.bountyLabel)) throw new RequestError(409, `issue does not carry the "${this.opts.bountyLabel}" label`);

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

      await this.deps.github.addLabel(req.repo, req.issue, FUNDED_LABEL);
      await this.deps.github.comment(
        req.repo,
        req.issue,
        [
          `**Funded: ${record.amount} USDC**, locked in escrow on Arc.`,
          ``,
          `- Escrow transaction: ${this.tx(fundTx)}`,
          `- Refundable to \`${payer}\` after ${new Date(deadline * 1000).toISOString()} if nothing is merged.`,
          ``,
          `To claim it, open a pull request that says \`Fixes #${req.issue}\` and add a line \`Payout: 0xYourWallet\` to the description. The bounty is released when the pull request is merged.`,
        ].join("\n"),
      );

      return { record, settleTx: settled.transaction, fundTx, payer };
    } finally {
      this.inFlight.delete(bountyId);
    }
  }

  // ---- GitHub events -----------------------------------------------------

  /** An issue got the bounty label: tell people how to fund it. */
  async onIssueLabeled(repo: string, issue: number) {
    const info = await this.deps.github.getIssue(repo, issue);
    if (!info) return;
    const bountyId = bountyIdOf(repo, issue);
    if (this.deps.store.get(bountyId)) return;
    this.deps.store.upsert({ bountyId, repo, issue, title: info.title, issueUrl: info.url, status: "open" });
    this.deps.store.log("opened", `${repo}#${issue} is open for funding`, { bountyId });
    await this.deps.github.comment(
      repo,
      issue,
      [
        `This issue is open for a bounty. Fund it with one paid call, no account needed:`,
        ``,
        "```",
        `POST ${this.opts.publicUrl}/fund`,
        `{"repo": "${repo}", "issue": ${issue}, "amount": "10"}`,
        "```",
        ``,
        `The endpoint answers \`402 Payment Required\` with the amount in USDC on Arc (x402). Pay it and the reward is locked in escrow until a pull request that fixes this issue is merged.`,
      ].join("\n"),
    );
  }

  /** A pull request was opened against a funded issue: move it to review. */
  async onPullOpened(repo: string, prNumber: number) {
    const pr = await this.deps.github.getPull(repo, prNumber);
    if (!pr) return;
    for (const issue of linkedIssues(pr.body)) {
      const bountyId = bountyIdOf(repo, issue);
      const record = this.deps.store.get(bountyId);
      if (!record || record.status !== "funded") continue;
      const wallet = payoutWallet(pr.body);
      this.deps.store.patch(bountyId, { status: "in_review", pr: pr.number, prUrl: pr.url, worker: wallet ?? undefined });
      this.deps.store.log("in_review", `${repo}#${issue}: pull request #${pr.number} by ${pr.author}`, { bountyId });
      if (!wallet) {
        await this.deps.github.comment(repo, pr.number, `This pull request targets a funded issue but names no payout wallet. Add a line \`Payout: 0xYourWallet\` to the description before it is merged.`);
      }
    }
  }

  /** A pull request was merged: sign the release, and submit it if configured to. */
  async onPullMerged(repo: string, prNumber: number) {
    // Re-read from the API rather than trusting the webhook body.
    const pr = await this.deps.github.getPull(repo, prNumber);
    if (!pr || !pr.merged) return [];
    if (pr.baseRef !== pr.defaultBranch) return [];

    const results: { issue: number; signature: `0x${string}`; payoutTx?: `0x${string}` }[] = [];
    for (const issue of linkedIssues(pr.body)) {
      const bountyId = bountyIdOf(repo, issue);
      const onchain = await this.deps.escrow.read(bountyId);
      if (onchain.status !== "funded") continue;

      // The wallet comes from the description. Only the author's own words count,
      // so nobody with edit rights can redirect the payout.
      if (pr.bodyEditor && pr.bodyEditor !== pr.author) {
        await this.deps.github.comment(repo, pr.number, `Payout for #${issue} is on hold: the description was last edited by @${pr.bodyEditor}, not the author. The author needs to re-save the description.`);
        this.deps.store.log("release_held", `${repo}#${issue}: description edited by ${pr.bodyEditor}`, { bountyId });
        continue;
      }
      const worker = payoutWallet(pr.body);
      if (!worker) {
        await this.deps.github.comment(repo, pr.number, `Merged, but no payout wallet was named, so the bounty for #${issue} stays in escrow.`);
        this.deps.store.log("release_held", `${repo}#${issue}: no payout wallet in pull request #${pr.number}`, { bountyId });
        continue;
      }

      const signature = await this.deps.attester.signRelease(bountyId, worker, pr.number);
      this.deps.store.patch(bountyId, { pr: pr.number, prUrl: pr.url, worker, releaseSignature: signature });
      this.deps.store.log("release_signed", `${repo}#${issue}: release signed for ${worker}`, { bountyId });

      let payoutTx: `0x${string}` | undefined;
      if (this.opts.autoSubmit) {
        payoutTx = await this.deps.escrow.release(bountyId, worker, pr.number, signature);
        await this.markReleased(bountyId, payoutTx);
      } else {
        await this.deps.github.comment(
          repo,
          pr.number,
          [`Merged. The bounty for #${issue} can be claimed by anyone submitting this signed release:`, "", "```", `bountyId:  ${bountyId}`, `worker:    ${worker}`, `prNumber:  ${pr.number}`, `signature: ${signature}`, "```"].join("\n"),
        );
      }
      results.push({ issue, signature, payoutTx });
    }
    return results;
  }

  /** Called after a release lands on chain, whoever submitted it. */
  async markReleased(bountyId: `0x${string}`, payoutTx: `0x${string}`) {
    const record = this.deps.store.get(bountyId);
    if (!record || record.status === "released") return;
    this.deps.store.patch(bountyId, { status: "released", payoutTx });
    this.deps.store.log("released", `${record.repo}#${record.issue}: ${record.amount} USDC paid to ${record.worker}`, { bountyId, tx: payoutTx });
    await this.deps.github.comment(record.repo, record.issue, `**Paid: ${record.amount} USDC** to \`${record.worker}\` for pull request #${record.pr}.\n\nPayout transaction: ${this.tx(payoutTx)}`);
    await this.deps.github.removeLabel(record.repo, record.issue, FUNDED_LABEL);
    await this.deps.github.closeIssue(record.repo, record.issue);
  }

  /** An issue was closed with nothing merged: give the money back. */
  async onIssueClosed(repo: string, issue: number) {
    const bountyId = bountyIdOf(repo, issue);
    const onchain = await this.deps.escrow.read(bountyId);
    if (onchain.status !== "funded") return undefined;
    // A merge may be closing this issue right now; the release path owns that case.
    if (this.deps.store.get(bountyId)?.releaseSignature) return undefined;

    const signature = await this.deps.attester.signRefund(bountyId);
    this.deps.store.patch(bountyId, { refundSignature: signature });
    const tx = await this.deps.escrow.refund(bountyId, signature);
    const record = this.deps.store.patch(bountyId, { status: "refunded", payoutTx: tx });
    this.deps.store.log("refunded", `${repo}#${issue}: bounty returned to ${onchain.funder}`, { bountyId, tx });
    await this.deps.github.removeLabel(repo, issue, FUNDED_LABEL);
    await this.deps.github.comment(repo, issue, `**Refunded: ${record?.amount ?? fromBaseUnits(onchain.amount)} USDC** to \`${onchain.funder}\`. The issue was closed without a merged pull request.\n\nRefund transaction: ${this.tx(tx)}`);
    return tx;
  }
}
