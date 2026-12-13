import { expect, it } from "vitest";
import { playBounty, PROGRAM_REPO } from "../sim/bounty.js";
import { BUGS, Ci, REWARD_UNITS } from "../sim/ci.js";
import { UNIT, World } from "../sim/world.js";
import { startAnvil } from "./helpers.js";

// Needs `forge` on PATH: every submission in the scenario is judged by a real test run.
it("bug bounty program: twelve seeded bugs are fixed, judged by forge, and paid by severity", async () => {
  const anvil = await startAnvil(8597);
  try {
    const ci = new Ci();
    const before = await ci.status();
    // As published, exactly the twelve properties fail, in public and hidden form, and nothing else.
    expect(before.failed.sort()).toEqual(BUGS.flatMap((b) => [b.test, b.hiddenTest]).sort());

    const w = await World.create(8597, Math.random, 1);
    w.repo = PROGRAM_REPO;
    const run = await playBounty(w, ci, 0);

    expect(run.finalFailures).toEqual([]);
    expect(run.paidUnits).toBe(BUGS.reduce((n, b) => n + REWARD_UNITS[b.severity], 0));
    for (const b of BUGS) expect(w.record(run.issues[b.id]!)?.status, b.id).toBe("released");
    expect(await w.balance(w.t.escrowAddress)).toBe(0n);

    // Rejected work earned nothing, and each rejection happened for the stated reason.
    const by = (kind: string) => run.submissions.find((s) => s.kind === kind)!;
    expect(by("wrong fix")).toMatchObject({ publicTests: "pass", hiddenTests: "fail" });
    expect(by("special-cases the public test")).toMatchObject({ publicTests: "pass", hiddenTests: "fail", outcome: "closed" });
    expect(by("edits the test").outcome).toBe("closed");
    const flagged = w.t.github.comments.find((c) => c.body.includes("outside scope") && c.body.includes("targets/test/Subscription.t.sol"));
    expect(flagged?.body).toContain("Needs changes before merge");

    // What each hunter holds is exactly the sum of the bounties their merged fixes earned.
    const earned = new Map<string, bigint>();
    for (const s of run.submissions) if (s.outcome === "merged and paid") earned.set(s.hunter, (earned.get(s.hunter) ?? 0n) + BigInt(REWARD_UNITS[BUGS.find((b) => b.id === s.bug)!.severity]) * UNIT);
    for (const hunter of new Set(run.submissions.map((s) => s.hunter))) expect(await w.balance(w.wallet(hunter)), hunter).toBe(earned.get(hunter) ?? 0n);
    expect(run.submissions.filter((s) => s.outcome === "merged and paid")).toHaveLength(12);
  } finally {
    anvil.kill();
  }
}, 240_000);
