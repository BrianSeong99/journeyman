/**
 * A bug bounty program for USDC contracts, on your laptop: a local chain, the real
 * server, a simulated GitHub, and a real `forge test` run for every submission.
 * Open http://localhost:8787 to watch.
 *
 *   npm run demo:bounty                       (needs `anvil` and `forge` on PATH)
 *   RECORD=../web/src/recording.json BENCH=../benchmarks/bounty-run.json npm run demo:bounty
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { serve } from "@hono/node-server";
import { serveBoard } from "../src/static.js";
import type { BountyRecord, EventRecord } from "../src/store.js";
import { playBounty, PROGRAM_REPO } from "../sim/bounty.js";
import { Ci } from "../sim/ci.js";
import { World } from "../sim/world.js";
import { startAnvil } from "../test/helpers.js";

const PORT = Number(process.env.PORT ?? 8787);
const PACE = Number(process.env.STEP_MS ?? 900);

const anvil = await startAnvil(8545);
const ci = new Ci();
await ci.status(); // compile once so the first judged pull request is not slow
const w = await World.create(8545, Math.random, 1);
w.repo = PROGRAM_REPO;
const built = serveBoard(w.t.app);
const server = serve({ fetch: w.t.app.fetch, port: PORT });
console.log(`Journeyman bounty demo on http://localhost:${PORT}${built ? "" : "  (front end not built: run `npm run build` in web/)"}`);

type Frame = { dt: number; event: Omit<EventRecord, "id" | "at">; bounties: Partial<BountyRecord>[] };
const frames: Frame[] = [];
let last = Date.now();
const slim = ({ releaseSignature, refundSignature, settleTx, claimants, ...rest }: BountyRecord) => rest;
w.t.store.onEvent((e) => {
  const now = Date.now();
  const { id, at, ...event } = e;
  const frame: Frame = { dt: now - last, event, bounties: [] };
  frames.push(frame);
  last = now;
  // Records are patched around the log call, so read them a moment later.
  queueMicrotask(() => (frame.bounties = w.t.store.list().map(slim)));
});

await new Promise((r) => setTimeout(r, Number(process.env.START_DELAY_MS ?? 3000)));
const started = Date.now();
const run = await playBounty(w, ci, PACE, (line) => {
  console.log(`\n▸ ${line}`);
  w.t.store.log("caption", line);
});
const seconds = Math.round((Date.now() - started) / 100) / 10;
console.table(run.submissions);

if (process.env.RECORD) {
  const seen = new Map<string, string>();
  for (const f of frames) {
    f.bounties = f.bounties.filter((b) => {
      const text = JSON.stringify({ ...b, updatedAt: 0 });
      if (seen.get(b.bountyId!) === text) return false;
      seen.set(b.bountyId!, text);
      return true;
    });
  }
  writeFileSync(process.env.RECORD, JSON.stringify({ repo: PROGRAM_REPO, info: { network: "eip155:31337", explorerUrl: "", settler: "local", bountyLabel: "bounty" }, frames }));
  console.log(`saved ${frames.length} frames to ${process.env.RECORD}`);
}
if (process.env.BENCH) {
  const ciTimes = run.submissions.map((s) => s.ciSeconds).filter((s): s is number => s !== null);
  mkdirSync(dirname(process.env.BENCH), { recursive: true });
  writeFileSync(
    process.env.BENCH,
    JSON.stringify(
      {
        scenario: "bug bounty program, 4 contracts, 12 seeded bugs",
        chain: "local anvil node (not Arc)",
        github: "simulated",
        stepMs: PACE,
        wallSeconds: seconds,
        bounties: Object.keys(run.issues).length,
        fixedAndPaid: run.submissions.filter((s) => s.outcome === "merged and paid").length,
        rejected: run.submissions.filter((s) => s.outcome !== "merged and paid").length,
        paidUsdc: w.amount(run.paidUnits),
        forgeRuns: ci.runs,
        ciSecondsMedian: ciTimes.sort((a, b) => a - b)[Math.floor(ciTimes.length / 2)],
        ciSecondsMax: Math.max(...ciTimes),
        finalFailures: run.finalFailures,
        submissions: run.submissions,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`saved benchmark to ${process.env.BENCH}`);
}

server.close();
if (process.env.KEEP_OPEN === "1") await new Promise(() => {});
anvil.kill();
process.exit(run.finalFailures.length ? 1 : 0);
