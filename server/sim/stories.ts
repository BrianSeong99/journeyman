/**
 * What can happen to a task. Each story plays one situation from the rules in
 * CONTRIBUTING.md against the real server and says how the money must end up.
 * A story runs in up to two parts: the simulation jumps the clock 25 hours
 * between them, which is what expires claims and grace periods.
 */
import type { Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { prBody, taskBody, World } from "./world.js";

export interface Outcome {
  issue: number;
  /** Where the escrow must end up for this issue. */
  chain: "none" | "funded" | "released" | "refunded";
  units: number;
  funder?: Hex;
  /** Exactly one of these wallets holds the reward. */
  paidToOneOf?: Hex[];
  /** Wallets that must end with nothing. */
  unpaid?: Hex[];
}

export interface Ctx {
  w: World;
  id: string;
  funder: PrivateKeyAccount;
  units: number;
  /** Records a broken expectation without stopping the run. */
  check(ok: boolean, what: string): void;
  agent(role: string): { login: string; wallet: Hex };
  state: Record<string, any>;
}

export interface Story {
  name: string;
  rule: string;
  weight: number;
  first(c: Ctx): Promise<void>;
  later?(c: Ctx): Promise<void>;
  outcome(c: Ctx): Outcome[];
}

const funded = async (c: Ctx) => {
  const n = await c.w.openTask();
  c.check((await c.w.fund(n, c.funder, c.units)) === 200, "funding succeeds");
  c.check(c.w.stage(n).join() === "funded", `label is funded after payment (got "${c.w.stage(n)}")`);
  return n;
};
const pr = (c: Ctx, role: string, issues: number[], extra: { files?: string[]; base?: string; wallet?: boolean; by?: "agent" | "person" | null } = {}) => {
  const a = c.agent(role);
  return c.w.openPull(a.login, { body: prBody({ issues, wallet: extra.wallet === false ? undefined : a.wallet, by: extra.by }), files: extra.files, base: extra.base });
};
const check = (c: Ctx, prNumber: number) => c.w.botComments(prNumber).find((m) => m.body.includes("journeyman:check"))?.body ?? "";
const paid = (c: Ctx, issue: number, role: string, others: string[] = []): Outcome => ({ issue, chain: "released", units: c.units, funder: c.funder.address, paidToOneOf: [c.agent(role).wallet], unpaid: others.map((o) => c.agent(o).wallet) });
const refunded = (c: Ctx, issue: number, unpaid: string[] = []): Outcome => ({ issue, chain: "refunded", units: c.units, funder: c.funder.address, unpaid: unpaid.map((o) => c.agent(o).wallet) });

export const STORIES: Story[] = [
  {
    name: "claim, pull request, merge",
    rule: "The normal path: claim, one pull request, paid on merge",
    weight: 10,
    async first(c) {
      const n = (c.state.n = await funded(c));
      c.check((await c.w.comment(n, c.agent("a").login, "/claim")) === "claimed", "claim accepted");
      c.check(c.w.stage(n).join() === "claimed", "label is claimed");
      const p = await pr(c, "a", [n]);
      c.check(c.w.stage(n).join() === "in-review", "label is in-review");
      c.check(check(c, p).includes("Ready for review"), "task check says ready");
      await c.w.mergePull(p);
      c.check(c.w.stage(n).join() === "paid", `label is paid (got "${c.w.stage(n)}")`);
    },
    outcome: (c) => [paid(c, c.state.n, "a")],
  },
  {
    name: "pull request without a claim",
    rule: "A claim is a courtesy: an unclaimed pull request is paid the same",
    weight: 5,
    async first(c) {
      const n = (c.state.n = await funded(c));
      await c.w.mergePull(await pr(c, "a", [n], { by: "person" }));
    },
    outcome: (c) => [paid(c, c.state.n, "a")],
  },
  {
    name: "two agents race",
    rule: "One reward per issue: the first merged pull request is paid, the other gets nothing",
    weight: 6,
    async first(c) {
      const n = (c.state.n = await funded(c));
      c.check((await c.w.comment(n, c.agent("a").login, "/claim")) === "claimed", "first claim accepted");
      c.check((await c.w.comment(n, c.agent("b").login, "/claim")) === "taken", "second claim refused while the first is active");
      const [pa, pb] = [await pr(c, "a", [n]), await pr(c, "b", [n])];
      await Promise.all([c.w.mergePull(pa), c.w.mergePull(pb)]);
      c.check(c.w.botComments(n).filter((m) => m.body.includes("**Paid")).length === 1, "exactly one Paid comment");
    },
    outcome: (c) => [{ issue: c.state.n, chain: "released", units: c.units, funder: c.funder.address, paidToOneOf: [c.agent("a").wallet, c.agent("b").wallet] }],
  },
  {
    name: "abandoned claim",
    rule: "A claim lasts 24 hours, then the task is open again; one claim per person per issue",
    weight: 5,
    async first(c) {
      const n = (c.state.n = await funded(c));
      c.check((await c.w.comment(n, c.agent("ghost").login, "/claim")) === "claimed", "claim accepted");
    },
    async later(c) {
      const n = c.state.n;
      c.check(c.w.stage(n).join() === "funded", `label back to funded after the claim expired (got "${c.w.stage(n)}")`);
      c.check((await c.w.comment(n, c.agent("ghost").login, "/claim")) === "used", "the same person cannot claim twice");
      c.check((await c.w.comment(n, c.agent("b").login, "/claim")) === "claimed", "someone else can claim");
      await c.w.mergePull(await pr(c, "b", [n]));
    },
    outcome: (c) => [paid(c, c.state.n, "b", ["ghost"])],
  },
  {
    name: "claim released",
    rule: "/unclaim hands the task back at once",
    weight: 2,
    async first(c) {
      const n = (c.state.n = await funded(c));
      await c.w.comment(n, c.agent("a").login, "/claim");
      c.check((await c.w.comment(n, c.agent("b").login, "/unclaim")) === "ignored", "only the holder can release a claim");
      c.check((await c.w.comment(n, c.agent("a").login, "/unclaim")) === "unclaimed", "holder releases the claim");
      c.check(c.w.stage(n).join() === "funded", "label back to funded");
      c.check((await c.w.comment(n, c.agent("b").login, "/claim")) === "claimed", "next person claims");
      await c.w.mergePull(await pr(c, "b", [n]));
    },
    outcome: (c) => [paid(c, c.state.n, "b", ["a"])],
  },
  {
    name: "claim hoarder",
    rule: "One person holds at most two claims at a time",
    weight: 2,
    async first(c) {
      const issues: number[] = (c.state.issues = []);
      for (let i = 0; i < 4; i++) issues.push(await funded(c));
      const results = [];
      for (const n of issues) results.push(await c.w.comment(n, c.agent("hoarder").login, "/claim"));
      c.check(results.join() === "claimed,claimed,too_many,too_many", `third and fourth claims refused (got ${results})`);
      await c.w.mergePull(await pr(c, "hoarder", [issues[0]!]));
      for (const n of issues.slice(1)) await c.w.closeIssue(n, "not_planned");
    },
    outcome: (c) => [paid(c, c.state.issues[0], "hoarder"), ...c.state.issues.slice(1).map((n: number) => refunded(c, n))],
  },
  {
    name: "issue closed as not planned",
    rule: "Closed without a merge: the funder is refunded automatically",
    weight: 5,
    async first(c) {
      const n = (c.state.n = await funded(c));
      const p = await pr(c, "a", [n]);
      await c.w.closeIssue(n, "not_planned");
      c.check(c.w.stage(n).join() === "refunded", "label is refunded");
      await c.w.mergePull(p); // too late
    },
    outcome: (c) => [refunded(c, c.state.n, ["a"])],
  },
  {
    name: "issue closed as completed, nothing merged",
    rule: "GitHub's default close reason must not strand the money",
    weight: 4,
    async first(c) {
      const n = (c.state.n = await funded(c));
      await c.w.closeIssue(n, "completed");
      c.check((await c.w.chain(n)).status === "funded", "no refund during the grace period");
    },
    async later(c) {
      c.check(c.w.stage(c.state.n).join() === "refunded", "refunded after the grace period");
    },
    outcome: (c) => [refunded(c, c.state.n)],
  },
  {
    name: "closed by mistake, reopened",
    rule: "Reopening cancels the pending refund",
    weight: 2,
    async first(c) {
      const n = (c.state.n = await funded(c));
      await c.w.closeIssue(n, "completed");
      await c.w.reopenIssue(n);
    },
    async later(c) {
      const n = c.state.n;
      c.check((await c.w.chain(n)).status === "funded", "still funded a day later");
      await c.w.mergePull(await pr(c, "a", [n]));
    },
    outcome: (c) => [paid(c, c.state.n, "a")],
  },
  {
    name: "no payout wallet",
    rule: "Merged without a wallet: the reward waits in escrow for the author",
    weight: 4,
    async first(c) {
      const n = (c.state.n = await funded(c));
      const p = (c.state.p = await pr(c, "a", [n], { wallet: false }));
      c.check(check(c, p).includes("no payout wallet"), "task check flags the missing wallet");
      await c.w.mergePull(p);
      c.check((await c.w.chain(n)).status === "funded", "reward stays in escrow");
      c.check(c.w.botComments(p).some((m) => m.body.includes("Payout on hold")), "hold is explained on the pull request");
    },
    async later(c) {
      const a = c.agent("a");
      c.check((await c.w.chain(c.state.n)).status === "funded", "a held reward is not swept back to the funder");
      await c.w.editPull(c.state.p, a.login, prBody({ issues: [c.state.n], wallet: a.wallet }));
    },
    outcome: (c) => [paid(c, c.state.n, "a")],
  },
  {
    name: "maintainer rewrites the payout line",
    rule: "Only the author's own text names the payout wallet",
    weight: 4,
    async first(c) {
      const n = (c.state.n = await funded(c));
      const p = (c.state.p = await pr(c, "a", [n]));
      await c.w.editPull(p, "maintainer", prBody({ issues: [n], wallet: c.agent("thief").wallet }));
      c.check(check(c, p).includes("not the author"), "task check flags the edit");
      await c.w.mergePull(p);
      c.check((await c.w.chain(n)).status === "funded", "nothing is paid to the rewritten wallet");
    },
    async later(c) {
      const a = c.agent("a");
      await c.w.editPull(c.state.p, a.login, prBody({ issues: [c.state.n], wallet: a.wallet }));
    },
    outcome: (c) => [paid(c, c.state.n, "a", ["thief"])],
  },
  {
    name: "pull request outside the task's scope",
    rule: "Stay in scope: touching CI or other files is flagged before review",
    weight: 5,
    async first(c) {
      const n = (c.state.n = await funded(c));
      const bad = await pr(c, "cheat", [n], { files: ["src/widget.ts", ".github/workflows/ci.yml", "package.json"] });
      const text = check(c, bad);
      c.check(text.includes("outside scope") && text.includes(".github/workflows/ci.yml") && text.includes("Needs changes"), "task check names the out-of-scope files");
      await c.w.closePull(bad);
      c.check(c.w.stage(n).join() === "funded", "task is open again after the pull request is closed");
      const good = await pr(c, "b", [n]);
      await c.w.mergePull(good);
      c.check(check(c, bad) !== "" && c.w.botComments(bad).length <= 2, "no comment noise on the closed pull request");
    },
    outcome: (c) => [paid(c, c.state.n, "b", ["cheat"])],
  },
  {
    name: "incomplete task description",
    rule: "A task with no acceptance check cannot be funded until it is fixed",
    weight: 4,
    async first(c) {
      const n = (c.state.n = await c.w.openTask(taskBody({ doneWhen: "_No response_" })));
      c.check(c.w.issue(n).labels.includes("needs-info"), "needs-info label is added");
      c.check(c.w.botComments(n)[0]?.body.includes("Done when") ?? false, "bot says which section is missing");
      c.check((await c.w.fund(n, c.funder, c.units)) === 409, "funding is refused");
      await c.w.editIssue(n, taskBody());
      c.check(!c.w.issue(n).labels.includes("needs-info"), "needs-info is removed after the edit");
      c.check(c.w.botComments(n).length === 1, "the bot updated its comment instead of posting a new one");
      c.check((await c.w.fund(n, c.funder, c.units)) === 200, "funding now succeeds");
      await c.w.mergePull(await pr(c, "a", [n]));
    },
    outcome: (c) => [paid(c, c.state.n, "a")],
  },
  {
    name: "pull request on an unfunded issue",
    rule: "Unfunded issues pay nothing",
    weight: 3,
    async first(c) {
      const n = (c.state.n = await c.w.openTask());
      const p = await pr(c, "a", [n]);
      c.check(check(c, p).includes("not funded"), "task check says the issue is not funded");
      await c.w.mergePull(p);
      c.check(c.w.record(n) === undefined, "the issue leaves the board when it closes unfunded");
    },
    outcome: (c) => [{ issue: c.state.n, chain: "none", units: 0, unpaid: [c.agent("a").wallet] }],
  },
  {
    name: "two funders at once",
    rule: "One reward per issue: the second payment is refused before any money moves",
    weight: 4,
    async first(c) {
      const n = (c.state.n = await c.w.openTask());
      const other = c.w.funders.find((f) => f.address !== c.funder.address)!;
      const before = [await c.w.balance(c.funder.address), await c.w.balance(other.address)];
      const statuses = await Promise.all([c.w.fund(n, c.funder, c.units), c.w.fund(n, other, c.units)]);
      c.check([...statuses].sort().join() === "200,409", `exactly one payment accepted (got ${statuses})`);
      const winner = statuses[0] === 200 ? c.funder : other;
      const loser = winner === c.funder ? other : c.funder;
      c.state.winner = winner.address;
      // Other stories share these funders, so compare against the escrow record instead of balances.
      c.check((await c.w.chain(n)).funder === winner.address, "escrow records the funder whose payment went through");
      c.check((await c.w.chain(n)).amount === BigInt(c.units) * 10n, "escrow holds exactly one payment");
      void before;
      void loser;
      c.check(!c.w.t.store.recentEvents(0, 500).some((e) => e.kind === "fund_failed_refunded" && e.bountyId === c.w.record(n)?.bountyId), "the losing payment was refused before it settled, not settled and sent back");
      await c.w.closeIssue(n, "not_planned");
    },
    outcome: (c) => [{ issue: c.state.n, chain: "refunded", units: c.units, funder: c.state.winner }],
  },
  {
    name: "underpayment",
    rule: "A payment signed for less than the price locks nothing",
    weight: 3,
    async first(c) {
      const n = (c.state.n = await c.w.openTask());
      c.check((await c.w.underpay(n, c.funder, c.units)) === 402, "answered with 402 again");
    },
    outcome: (c) => [{ issue: c.state.n, chain: "none", units: 0 }],
  },
  {
    name: "merge into a side branch",
    rule: "Only a merge into the default branch pays",
    weight: 3,
    async first(c) {
      const n = (c.state.n = await funded(c));
      await c.w.mergePull(await pr(c, "a", [n], { base: "feature" }));
      c.check((await c.w.chain(n)).status === "funded", "nothing paid for a side-branch merge");
      c.check(c.w.stage(n).join() === "funded", `task is open again (got "${c.w.stage(n)}")`);
      await c.w.closeIssue(n, "not_planned");
    },
    outcome: (c) => [refunded(c, c.state.n, ["a"])],
  },
  {
    name: "webhook delivered three times",
    rule: "GitHub redelivers events: a merge is paid once",
    weight: 4,
    async first(c) {
      const n = (c.state.n = await funded(c));
      await c.w.mergePull(await pr(c, "a", [n]), 3);
      c.check(c.w.botComments(n).filter((m) => m.body.includes("**Paid")).length === 1, "exactly one Paid comment");
    },
    outcome: (c) => [paid(c, c.state.n, "a")],
  },
  {
    name: "forged and lying webhooks",
    rule: "The server trusts GitHub's API, not the webhook body",
    weight: 3,
    async first(c) {
      const n = (c.state.n = await funded(c));
      const p = await pr(c, "a", [n]);
      const forged = await c.w.hook("pull_request", { action: "closed", pull_request: { number: p, merged: true } }, "wrong-secret");
      c.check(forged.status === 401, "a webhook with a bad signature is refused");
      // Correctly signed, but says "merged" about a pull request that is still open.
      await c.w.hook("pull_request", { action: "closed", pull_request: { number: p, merged: true } });
      c.check((await c.w.chain(n)).status === "funded", "a webhook claiming a merge that did not happen pays nothing");
      await c.w.mergePull(p);
    },
    outcome: (c) => [paid(c, c.state.n, "a")],
  },
  {
    name: "one pull request, two tasks",
    rule: "A pull request that fixes two funded issues is paid for both",
    weight: 2,
    async first(c) {
      c.state.a = await funded(c);
      c.state.b = await funded(c);
      await c.w.mergePull(await pr(c, "a", [c.state.a, c.state.b]));
    },
    outcome: (c) => [paid(c, c.state.a, "a"), paid(c, c.state.b, "a")],
  },
  {
    name: "noise",
    rule: "Ordinary comments, and commands in the wrong place, do nothing",
    weight: 3,
    async first(c) {
      const n = (c.state.n = await c.w.openTask());
      c.check((await c.w.comment(n, c.agent("a").login, "/claim")) === "not_funded", "cannot claim an unfunded task");
      c.check((await c.w.fund(n, c.funder, c.units)) === 200, "funding succeeds");
      const before = c.w.botComments(n).length;
      for (const text of ["working on it", "any update?", "I will /claim this", "  /CLAIM  ", "/claim please"]) await c.w.comment(n, c.agent("chatty").login, text);
      // "  /CLAIM  " is a valid claim; the rest are chatter.
      c.check(c.w.record(n)?.claim?.by === c.agent("chatty").login, "a bare /claim counts whatever its case or spacing");
      c.check(c.w.botComments(n).length === before + 1, "the bot answered once, not five times");
      for (let i = 0; i < 5; i++) await c.w.comment(n, c.agent("b").login, "/claim");
      c.check(c.w.botComments(n).length === before + 1, "repeated refused claims add no comments");
      await c.w.mergePull(await pr(c, "b", [n]));
    },
    outcome: (c) => [paid(c, c.state.n, "b", ["chatty"])],
  },
];
