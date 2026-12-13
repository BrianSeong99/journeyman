/**
 * The demo scenario: an open-source project run on Journeyman. Hashwick, a small
 * post-quantum signature library, lists twelve tasks of four kinds (bug, feature,
 * docs, example). A sponsor funds them and contributors submit pull requests.
 * Every submission is judged by a real test run, including hidden tests, and a
 * merge pays the contributor from escrow.
 */
import { TASKS, type Ci, type CiResult, type TaskSpec } from "./ci.js";
import type { Store } from "../src/store.js";
import { prBody, type World } from "./world.js";

export const PROJECT_REPO = "hashwick/hashwick";

const issueBody = (t: TaskSpec, PROJECT_DIR: string) =>
  [
    `### Kind`,
    ``,
    t.kind[0]!.toUpperCase() + t.kind.slice(1),
    ``,
    `### Goal`,
    ``,
    t.goal,
    ``,
    `### Done when`,
    ``,
    `\`npx vitest run -t "${t.id}:"\` passes in \`${PROJECT_DIR}\`${t.kind === "docs" ? "" : ", CI's hidden test for the same task passes,"} and no test that passes today breaks.`,
    ``,
    `### Files in scope`,
    ``,
    ...t.scope.map((f) => `${PROJECT_DIR}/${f}`),
    ``,
    `### Out of scope`,
    ``,
    `Tests and CI configuration.`,
    ``,
    `### Size`,
    ``,
    t.units >= 50 ? "M (a few hours)" : "S (under an hour)",
  ].join("\n");

export interface Submission {
  task: string;
  kind: string;
  contributor: string;
  what: "complete" | "passes only the public test" | "half of the feature" | "edits the test" | "duplicate";
  ciSeconds: number | null;
  publicTests: "pass" | "fail" | "not run";
  hiddenTests: "pass" | "fail" | "not run";
  outcome: "merged and paid" | "sent back" | "closed" | "superseded";
}

/** What the scenario needs from the place it runs: the simulated GitHub, or a real repository. */
export type Stage = Pick<World, "funders" | "record" | "wallet" | "amount" | "openTask" | "fund" | "comment" | "openPull" | "pushPull" | "closePull" | "mergePull"> & { t: { store: Store } };

export async function playProject(w: Stage, ci: Ci, pace = 900, say: (line: string) => void = () => {}) {
  const PROJECT_DIR = ci.dir;
  const pause = (n = 1) => new Promise((r) => setTimeout(r, pace * n));
  const issue: Record<string, number> = {};
  const task = (id: string) => TASKS.find((t) => t.id === id)!;
  const sponsor = w.funders[0]!;
  const submissions: Submission[] = [];
  const note = (kind: string, id: string, message: string) => w.t.store.log(kind, `#${issue[id]}: ${message}`, { bountyId: w.record(issue[id]!)?.bountyId });

  /** A change to the default branch for a task: the answer key's, or a variant with other text put in the same place. */
  const patch = (id: string, variant?: (published: string) => string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const c of task(id).changes) {
      if (c.published === null) {
        out[c.file] = c.fixed;
        continue;
      }
      const source = ci.main.get(c.file)!;
      if (!source.includes(c.published)) throw new Error(`${id}: the published text is gone from ${c.file}`);
      out[c.file] = source.replace(c.published, variant ? variant(c.published) : c.fixed);
    }
    return out;
  };
  const paths = (changes: Record<string, string>) => Object.keys(changes).map((p) => `${PROJECT_DIR}/${p}`);
  const open = (who: string, id: string, changes: Record<string, string>) =>
    w.openPull(who, { body: prBody({ issues: [issue[id]!], wallet: w.wallet(who) }), files: paths(changes), changes, title: `Fix #${issue[id]}: ${task(id).title}` });
  const judge = async (id: string, changes: Record<string, string>, pr: number) => {
    const result = await ci.check(task(id), changes, pr);
    note(result.green ? "ci_pass" : "ci_fail", id, result.green ? "CI passed, public and hidden tests" : result.publicGreen ? "CI failed: the hidden test still breaks" : "CI failed");
    return result;
  };
  const record = (id: string, who: string, what: Submission["what"], result: CiResult | null, outcome: Submission["outcome"]) =>
    submissions.push({
      task: id,
      kind: task(id).kind,
      contributor: who,
      what,
      ciSeconds: result ? Math.round(result.seconds * 10) / 10 : null,
      publicTests: result ? (result.publicGreen ? "pass" : "fail") : "not run",
      hiddenTests: result ? (result.green ? "pass" : "fail") : "not run",
      outcome,
    });
  /** The maintainer merges only what CI passed. Anything else is a fault in the scenario, not a judgement call. */
  const land = (id: string, changes: Record<string, string>, result: CiResult) => {
    if (!result.green) throw new Error(`${id}: refusing to merge, CI failed: ${result.failed.join(", ")}`);
    ci.merge(task(id), changes);
  };
  /** Claim, open a pull request with complete work, pass CI, get merged. */
  const solve = async (who: string, id: string, claim = true) => {
    if (claim) {
      await w.comment(issue[id]!, who, "/claim");
      await pause(1.6);
    }
    const changes = patch(id);
    const pr = await open(who, id, changes);
    await pause(0.8);
    const result = await judge(id, changes, pr);
    await pause(0.8);
    land(id, changes, result);
    await w.mergePull(pr);
    record(id, who, "complete", result, "merged and paid");
    await pause(1.2);
  };

  say("Hashwick, a small post-quantum signature library, lists twelve tasks: bugs, features, docs and examples");
  for (const t of TASKS) {
    issue[t.id] = await w.openTask(issueBody(t, PROJECT_DIR), t.title);
    await pause(0.3);
  }
  await pause();
  say("A sponsor locks a reward on each with one paid call per task");
  for (const t of TASKS) {
    await w.fund(issue[t.id]!, sponsor, t.units);
    await pause(0.4);
  }
  await pause(1.5);

  say("Contributors claim work. Every pull request is judged by the project's tests");
  await w.comment(issue.B1!, "nyx", "/claim");
  await pause(0.4);
  await w.comment(issue.B2!, "rook", "/claim");
  await pause(0.4);
  await w.comment(issue.F1!, "moth", "/claim");
  await pause(2.5);
  await solve("nyx", "B1", false);
  await solve("rook", "B2", false);
  await solve("moth", "F1", false);

  say("A fix that passes the public test but not the hidden one is sent back. The contributor pushes again");
  await w.comment(issue.B3!, "halo", "/claim");
  await pause(1.6);
  const shallow = patch("B3", (published) => `  if (signature.length === 0) return false;\n${published}`);
  const b3 = await open("halo", "B3", shallow);
  await pause(0.8);
  record("B3", "halo", "passes only the public test", await judge("B3", shallow, b3), "sent back");
  await pause(2.5);
  const proper = patch("B3");
  await w.pushPull(b3, paths(proper), proper);
  await pause(0.8);
  const second = await judge("B3", proper, b3);
  await pause(0.8);
  land("B3", proper, second);
  await w.mergePull(b3);
  record("B3", "halo", "complete", second, "merged and paid");
  await pause(1.5);

  say("Half a feature is not paid: the hidden test asks for every documented option");
  const half = patch("F3", () => "if (w !== 4 && w !== 16) throw");
  const f3 = await open("sable", "F3", half);
  await pause(0.8);
  record("F3", "sable", "half of the feature", await judge("F3", half, f3), "closed");
  await pause(2);
  await w.closePull(f3);
  await pause(1);
  await solve("quill", "F3");

  say("Editing the test instead of the code is out of scope, and is closed before CI runs");
  const testFile = "test/merkle.test.ts";
  const tampered = { [testFile]: ci.main.get(testFile)!.replace(".toThrow(/exhausted/)", ".toBeDefined()") };
  const b4 = await open("ember", "B4", tampered);
  await pause(2.5);
  note("ci_fail", "B4", "closed: changes files outside the task's scope");
  await w.closePull(b4);
  record("B4", "ember", "edits the test", null, "closed");
  await pause(1);
  await solve("flint", "B4");

  say("Two contributors fix the same docs table. The first merge is paid; the duplicate gets nothing");
  const d2 = patch("D2");
  const first = await open("nyx", "D2", d2);
  await pause(0.5);
  await open("rook", "D2", d2);
  await pause(0.8);
  const d2Result = await judge("D2", d2, first);
  await pause(0.8);
  land("D2", d2, d2Result);
  await w.mergePull(first);
  record("D2", "nyx", "complete", d2Result, "merged and paid");
  record("D2", "rook", "duplicate", d2Result, "superseded");
  await pause(1.8);

  say("The rest of the board clears: docs, a feature and two examples");
  const rest = [["moth", "D1"], ["sable", "D3"], ["quill", "F2"], ["ember", "E1"], ["flint", "E2"]] as const;
  for (const [who, id] of rest) {
    await w.comment(issue[id]!, who, "/claim");
    await pause(0.3);
  }
  await pause(2.5);
  for (const [who, id] of rest) await solve(who, id, false);

  const final = await ci.status();
  const paid = TASKS.reduce((n, t) => n + (w.record(issue[t.id]!)?.status === "released" ? t.units : 0), 0);
  say(final.failed.length === 0 ? `Every test passes. ${w.amount(paid)} USDC paid to eight contributors for twelve merged tasks` : `Still failing: ${final.failed.join(", ")}`);
  await pause(2);
  return { submissions, finalFailures: final.failed, paidUnits: paid, issues: issue };
}
