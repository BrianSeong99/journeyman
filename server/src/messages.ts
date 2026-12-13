/**
 * Every comment the bot posts. One shape throughout: a bold status line, the
 * facts as a short list, then the next step. Each ends with a hidden marker so
 * the bot can update its own comment in place and agents can find it.
 */

/** Turn off to name people without notifying them, for demos whose "people" are not GitHub users. */
export const settings = { mention: true };
export const at = (login: string) => (settings.mention ? `@${login}` : `\`${login}\``);

export const marker = (kind: string) => `<!-- journeyman:${kind} -->`;
const when = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const join = (kind: string, lines: (string | false | undefined)[]) => [...lines.filter((l): l is string => typeof l === "string"), "", marker(kind)].join("\n");

/** A server on the maintainer's own machine has no address worth printing in a public comment. */
const isLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url);

export const openForFunding = (o: { publicUrl: string; repo: string; issue: number; unit: string; size: string | null }) =>
  join("task", [
    `**Open for funding.** The task description is complete${o.size ? ` (size ${o.size})` : ""}.`,
    ``,
    isLocal(o.publicUrl) ? `Fund it with one paid call to the maintainer's Journeyman server, no account needed:` : `Fund it with one paid call, no account needed:`,
    ``,
    "```",
    isLocal(o.publicUrl) ? `POST /fund` : `POST ${o.publicUrl}/fund`,
    `{"repo": "${o.repo}", "issue": ${o.issue}, "amount": "${o.unit}"}`,
    "```",
    ``,
    `The endpoint answers \`402 Payment Required\` with the amount in USDC on Arc (x402). Once paid, the reward is locked in escrow until a pull request that fixes this issue is merged.`,
  ]);

export const notReady = (missing: string[]) =>
  join("task", [
    `**Not ready to fund.** These sections are empty: ${missing.join(", ")}.`,
    ``,
    `A task needs a goal, a check CI can run, and the files a pull request may touch. Edit the issue and this comment updates itself.`,
  ]);

export const funded = (o: { amount: string; fundTx: string; funder: string; deadline: number; issue: number; claimHours: number }) =>
  join("funded", [
    `**Funded: ${o.amount} USDC**, locked in escrow on Arc.`,
    ``,
    `- Escrow transaction: ${o.fundTx}`,
    `- Refundable to \`${o.funder}\` after ${when(o.deadline * 1000)} if nothing is merged`,
    ``,
    `To work on it, comment \`/claim\` (holds it for ${o.claimHours} hours), then open a pull request with \`Fixes #${o.issue}\` and \`Payout: 0xYourWallet\` in the description. The reward is released when the pull request is merged.`,
  ]);

export const claimStatus = (o: { by?: string; expiresAt?: number; expired?: string; released?: string; note?: string }) =>
  join("claim", [
    o.by ? `**Claimed by ${at(o.by)}** until ${when(o.expiresAt!)}.` : o.expired ? `**Open again.** The claim by ${at(o.expired)} expired.` : o.released ? `**Open again.** ${at(o.released)} released the claim.` : `**No active claim.**`,
    o.by ? `A claim is a courtesy, not a lock: the reward goes to the pull request that is merged.` : undefined,
    o.note ? `` : undefined,
    o.note,
  ]);

export interface CheckTask {
  issue: number;
  state: "funded" | "unfunded" | "paid" | "refunded";
  amount?: string;
  outside: string[];
  scopeListed: boolean;
}

export function pullCheck(o: { tasks: CheckTask[]; wallet: string | null; submittedBy: "person" | "agent" | null; editedBy: string | null; files: number }) {
  const problems: string[] = [];
  const lines: string[] = [];
  for (const t of o.tasks) {
    if (t.state === "funded") lines.push(`- Task #${t.issue}: ${t.amount} USDC in escrow`);
    if (t.state === "unfunded") {
      lines.push(`- Task #${t.issue}: **not funded**. Merging this pays nothing`);
      problems.push(`#${t.issue} has no reward`);
    }
    if (t.state === "paid") lines.push(`- Task #${t.issue}: already paid to another pull request`);
    if (t.state === "refunded") lines.push(`- Task #${t.issue}: closed and refunded`);
    if (t.state === "funded" || t.state === "unfunded") {
      if (!t.scopeListed) lines.push(`- Files for #${t.issue}: the issue lists no scope, so this was not checked`);
      else if (t.outside.length === 0) lines.push(`- Files for #${t.issue}: all ${o.files} changed files are in scope`);
      else {
        const shown = t.outside.slice(0, 8).map((f) => `\`${f}\``).join(", ");
        lines.push(`- Files for #${t.issue}: **outside scope**: ${shown}${t.outside.length > 8 ? ` and ${t.outside.length - 8} more` : ""}`);
        problems.push("changes files outside the task's scope");
      }
    }
  }
  if (o.wallet) lines.push(`- Payout wallet: \`${o.wallet}\``);
  else {
    lines.push(`- Payout wallet: **missing**. Add a line \`Payout: 0xYourWallet\` to the description`);
    problems.push("no payout wallet");
  }
  if (o.editedBy) {
    lines.push(`- Description: last edited by ${at(o.editedBy)}, not the author. The author must re-save it before any payout`);
    problems.push("description was edited by someone else");
  }
  lines.push(o.submittedBy ? `- Submitted by: ${o.submittedBy === "agent" ? "an agent" : "a person"}` : `- Submitted by: **not stated**. Tick one box in the template`);
  if (!o.submittedBy) problems.push("author not stated");

  const live = o.tasks.some((t) => t.state === "funded" || t.state === "unfunded");
  const head = !live ? `**Nothing to pay here.**` : problems.length === 0 ? `**Ready for review.**` : `**Needs changes before merge:** ${problems.join("; ")}.`;
  return join("check", [head, ``, ...lines]);
}

export const held = (o: { issue: number; reason: "no_wallet" | "edited"; editor?: string }) =>
  join(`payout-${o.issue}`, [
    `**Payout on hold** for #${o.issue}. The reward stays in escrow.`,
    ``,
    o.reason === "no_wallet"
      ? `No payout wallet was named. The author can add \`Payout: 0xYourWallet\` to the description now and the reward is released.`
      : `The description was last edited by ${at(o.editor ?? "someone")}, not the author. The author needs to re-save the description and the reward is released.`,
  ]);

export const signedRelease = (o: { issue: number; bountyId: string; worker: string; pr: number; signature: string }) =>
  join(`payout-${o.issue}`, [
    `**Merged.** The reward for #${o.issue} can be collected by submitting this signed release to the escrow contract:`,
    ``,
    "```",
    `bountyId:  ${o.bountyId}`,
    `worker:    ${o.worker}`,
    `prNumber:  ${o.pr}`,
    `signature: ${o.signature}`,
    "```",
  ]);

export const paid = (o: { amount: string; worker: string; pr: number; tx: string }) =>
  join("paid", [`**Paid: ${o.amount} USDC** to \`${o.worker}\` for pull request #${o.pr}.`, ``, `- Payout transaction: ${o.tx}`]);

export const refunded = (o: { amount: string; funder: string; tx: string }) =>
  join("refunded", [`**Refunded: ${o.amount} USDC** to \`${o.funder}\`. The issue was closed without a merged pull request.`, ``, `- Refund transaction: ${o.tx}`]);

export const superseded = (o: { issue: number; pr: number }) =>
  join("check", [`**Nothing to pay here.** The reward for #${o.issue} went to pull request #${o.pr}, which was merged first.`]);
