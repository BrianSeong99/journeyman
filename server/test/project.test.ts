import { expect, it } from "vitest";
import { Ci, TASKS } from "../sim/ci.js";
import { playProject, PROJECT_REPO } from "../sim/project.js";
import { UNIT, World } from "../sim/world.js";
import { startAnvil } from "./helpers.js";

it("open-source project: twelve tasks of four kinds are done, judged by the project's tests, and paid", async () => {
  const anvil = await startAnvil(8597);
  try {
    const ci = new Ci();
    const before = await ci.status();
    // As published, each open task's own tests fail (docs tasks have no hidden test) and nothing else does.
    expect(before.failed.sort()).toEqual(TASKS.flatMap((t) => (t.kind === "docs" ? [t.id] : [t.id, `hidden ${t.id}`])).sort());

    const w = await World.create(8597, Math.random, 1);
    w.repo = PROJECT_REPO;
    const run = await playProject(w, ci, 0);

    expect(run.finalFailures).toEqual([]);
    expect(run.paidUnits).toBe(TASKS.reduce((n, t) => n + t.units, 0));
    for (const t of TASKS) {
      const record = w.record(run.issues[t.id]!);
      expect(record?.status, t.id).toBe("released");
      expect(record?.role, t.id).toBe(t.kind);
    }
    expect(await w.balance(w.t.escrowAddress)).toBe(0n);

    // Nothing was merged on a red run, and each rejection happened for the stated reason.
    for (const s of run.submissions.filter((x) => x.outcome === "merged and paid")) expect(s, s.task).toMatchObject({ publicTests: "pass", hiddenTests: "pass" });
    const by = (what: string) => run.submissions.find((s) => s.what === what)!;
    expect(by("passes only the public test")).toMatchObject({ publicTests: "pass", hiddenTests: "fail", outcome: "sent back" });
    expect(by("half of the feature")).toMatchObject({ publicTests: "pass", hiddenTests: "fail", outcome: "closed" });
    expect(by("edits the test").outcome).toBe("closed");
    const flagged = w.t.github.comments.find((c) => c.body.includes("outside scope") && c.body.includes("demo/hashwick-start/test/merkle.test.ts"));
    expect(flagged?.body).toContain("Needs changes before merge");

    // What each contributor holds is exactly what their merged work earned.
    const earned = new Map<string, bigint>();
    for (const s of run.submissions) if (s.outcome === "merged and paid") earned.set(s.contributor, (earned.get(s.contributor) ?? 0n) + BigInt(TASKS.find((t) => t.id === s.task)!.units) * UNIT);
    for (const who of new Set(run.submissions.map((s) => s.contributor))) expect(await w.balance(w.wallet(who)), who).toBe(earned.get(who) ?? 0n);
    expect(run.submissions.filter((s) => s.outcome === "merged and paid")).toHaveLength(12);
  } finally {
    anvil.kill();
  }
}, 240_000);
