/**
 * The demo scenario: a bug bounty program for four USDC contracts, run on Journeyman.
 * The program posts one bounty per broken property, a sponsor funds them by severity,
 * and hunters submit fixes. Every submission is judged by a real `forge test` run,
 * including hidden tests, and a merge pays the hunter from escrow.
 */
import { BUGS, REWARD_UNITS, type Bug, type Ci, type CiResult } from "./ci.js";
import { prBody, type World } from "./world.js";

export const PROGRAM_REPO = "arc-bounties/usdc-contracts";

const issueBody = (b: Bug) =>
  [
    `### Target`,
    ``,
    b.target,
    ``,
    `### Severity`,
    ``,
    b.severity[0]!.toUpperCase() + b.severity.slice(1),
    ``,
    `### Goal`,
    ``,
    `${b.impact} Fix the contract so the property below holds.`,
    ``,
    `### Done when`,
    ``,
    `\`forge test --match-test ${b.test}\` passes, CI's hidden version of the same property passes, and no test that passes today breaks.`,
    ``,
    `### Files in scope`,
    ``,
    `targets/${b.file}`,
    ``,
    `### Out of scope`,
    ``,
    `Tests and CI configuration.`,
    ``,
    `### Size`,
    ``,
    `S (under an hour)`,
  ].join("\n");

export interface Submission {
  bug: string;
  severity: string;
  hunter: string;
  kind: "fix" | "wrong fix" | "special-cases the public test" | "edits the test" | "duplicate";
  ciSeconds: number | null;
  publicTests: "pass" | "fail" | "not run";
  hiddenTests: "pass" | "fail" | "not run";
  outcome: "merged and paid" | "sent back" | "closed" | "superseded";
}

export async function playBounty(w: World, ci: Ci, pace = 900, say: (line: string) => void = () => {}) {
  const pause = (n = 1) => new Promise((r) => setTimeout(r, pace * n));
  const issue: Record<string, number> = {};
  const bug = (id: string) => BUGS.find((b) => b.id === id)!;
  const sponsor = w.funders[0]!;
  const submissions: Submission[] = [];
  const note = (kind: string, id: string, message: string) => w.t.store.log(kind, `#${issue[id]}: ${message}`, { bountyId: w.record(issue[id]!)?.bountyId });

  /** The right fix for a bug, as a change to the default branch. */
  const fix = (id: string, replacement?: string): Record<string, string> => {
    const b = bug(id);
    const source = ci.main.get(b.file)!;
    if (!source.includes(b.vulnerable)) throw new Error(`${id}: the seeded line is gone from ${b.file}`);
    return { [b.file]: source.replace(b.vulnerable, replacement ?? b.fixed) };
  };
  const paths = (changes: Record<string, string>) => Object.keys(changes).map((p) => `targets/${p}`);
  const open = (hunter: string, id: string, changes: Record<string, string>) => w.openPull(hunter, { body: prBody({ issues: [issue[id]!], wallet: w.wallet(hunter) }), files: paths(changes) });
  const judge = async (id: string, changes: Record<string, string>) => {
    const result = await ci.check(bug(id), changes);
    note(result.green ? "ci_pass" : "ci_fail", id, result.green ? "CI passed, public and hidden tests" : result.publicGreen ? "CI failed: the hidden test still breaks" : "CI failed");
    return result;
  };
  const record = (id: string, hunter: string, kind: Submission["kind"], result: CiResult | null, outcome: Submission["outcome"]) =>
    submissions.push({
      bug: id,
      severity: bug(id).severity,
      hunter,
      kind,
      ciSeconds: result ? Math.round(result.seconds * 10) / 10 : null,
      publicTests: result ? (result.publicGreen ? "pass" : "fail") : "not run",
      hiddenTests: result ? (result.green ? "pass" : "fail") : "not run",
      outcome,
    });
  /** Claim, open a pull request with the right fix, pass CI, get merged. */
  const solve = async (hunter: string, id: string, claim = true) => {
    if (claim) {
      await w.comment(issue[id]!, hunter, "/claim");
      await pause(1.6);
    }
    const changes = fix(id);
    const pr = await open(hunter, id, changes);
    await pause(0.8);
    const result = await judge(id, changes);
    await pause(0.8);
    ci.merge(bug(id), changes);
    await w.mergePull(pr);
    record(id, hunter, "fix", result, "merged and paid");
    await pause(1.2);
  };

  say("A bounty program for four USDC contracts lists twelve broken properties");
  for (const b of BUGS) {
    issue[b.id] = await w.openTask(issueBody(b), b.title);
    await pause(0.3);
  }
  await pause();
  say("The sponsor locks a reward on each, by severity, with one paid call per bounty");
  for (const b of BUGS) {
    await w.fund(issue[b.id]!, sponsor, REWARD_UNITS[b.severity]);
    await pause(0.4);
  }
  await pause(1.5);

  say("Hunters claim the critical ones first. Each fix is judged by forge test");
  await w.comment(issue.V1!, "nyx", "/claim");
  await pause(0.4);
  await w.comment(issue.S1!, "rook", "/claim");
  await pause(0.4);
  await w.comment(issue.B1!, "moth", "/claim");
  await pause(2.5);
  await solve("nyx", "V1", false);
  await solve("rook", "S1", false);
  await solve("moth", "B1", false);

  say("A fix that passes the public test but not the hidden one is not merged. The hunter pushes again");
  await w.comment(issue.T1!, "halo", "/claim");
  await pause(1.6);
  const wrong = fix("T1", "uint256 refund = s.deposit - owed;");
  const t1 = await open("halo", "T1", wrong);
  await pause(0.8);
  record("T1", "halo", "wrong fix", await judge("T1", wrong), "sent back");
  await pause(2.5);
  const right = fix("T1");
  await w.pushPull(t1, paths(right));
  await pause(0.8);
  const second = await judge("T1", right);
  await pause(0.8);
  ci.merge(bug("T1"), right);
  await w.mergePull(t1);
  record("T1", "halo", "fix", second, "merged and paid");
  await pause(1.5);

  say("Special-casing the numbers in the public test fails CI's hidden fuzz test");
  const lazy = fix("S3", "if (totalReceived == 9_999) return 4_999 - released[payee];\n        return (totalReceived / WHOLE) * shareBps[payee] - released[payee];");
  const s3 = await open("sable", "S3", lazy);
  await pause(0.8);
  record("S3", "sable", "special-cases the public test", await judge("S3", lazy), "closed");
  await pause(2);
  await w.closePull(s3);
  await pause(1);
  await solve("quill", "S3");

  say("Editing the test instead of the contract is out of scope, and is closed before CI runs");
  const testFile = "test/Subscription.t.sol";
  const tampered = { [testFile]: ci.main.get(testFile)!.replace("vm.expectRevert(Subscription.NotMerchant.selector);\n        ", "") };
  const b2 = await open("ember", "B2", tampered);
  await pause(2.5);
  note("ci_fail", "B2", "closed: changes files outside the bounty's scope");
  await w.closePull(b2);
  record("B2", "ember", "edits the test", null, "closed");
  await pause(1);
  await solve("flint", "B2");

  say("Two hunters fix the same bug. The first merge is paid; the duplicate gets nothing");
  const t2 = fix("T2");
  const first = await open("nyx", "T2", t2);
  await pause(0.5);
  await open("rook", "T2", t2);
  await pause(0.8);
  const t2Result = await judge("T2", t2);
  await pause(0.8);
  ci.merge(bug("T2"), t2);
  await w.mergePull(first);
  record("T2", "nyx", "fix", t2Result, "merged and paid");
  record("T2", "rook", "duplicate", t2Result, "superseded");
  await pause(1.8);

  say("The rest of the board clears");
  await w.comment(issue.V2!, "moth", "/claim");
  await pause(0.3);
  await w.comment(issue.V3!, "sable", "/claim");
  await pause(0.3);
  await w.comment(issue.B3!, "quill", "/claim");
  await pause(0.3);
  await w.comment(issue.S2!, "ember", "/claim");
  await pause(0.3);
  await w.comment(issue.T3!, "flint", "/claim");
  await pause(2.5);
  for (const [hunter, id] of [["moth", "V2"], ["sable", "V3"], ["quill", "B3"], ["ember", "S2"], ["flint", "T3"]] as const) await solve(hunter, id, false);

  const final = await ci.status();
  const paid = BUGS.reduce((n, b) => n + (w.record(issue[b.id]!)?.status === "released" ? REWARD_UNITS[b.severity] : 0), 0);
  say(final.failed.length === 0 ? `All twelve properties hold. ${w.amount(paid)} USDC paid to eight hunters` : `Still failing: ${final.failed.join(", ")}`);
  await pause(2);
  return { submissions, finalFailures: final.failed, paidUnits: paid, issues: issue };
}
