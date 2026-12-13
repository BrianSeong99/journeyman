/**
 * A company staffed by agents ships a product, on your laptop: a local chain,
 * the real server, a simulated GitHub. Open http://localhost:8787 to watch.
 *
 *   npm run demo:company                      (needs `anvil` from Foundry on PATH)
 *   RECORD=../web/src/recording.json npm run demo:company     also saves a replay
 */
import { writeFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveBoard } from "../src/static.js";
import type { BountyRecord, EventRecord } from "../src/store.js";
import { COMPANY_REPO, playCompany } from "../sim/company.js";
import { World } from "../sim/world.js";
import { startAnvil } from "../test/helpers.js";

const PORT = Number(process.env.PORT ?? 8787);
const PACE = Number(process.env.STEP_MS ?? 900);
const LOOP = process.env.LOOP === "1";

const anvil = await startAnvil(8545);
do {
  const w = await World.create(8545, Math.random, 1);
  w.repo = COMPANY_REPO;
  const built = serveBoard(w.t.app);
  const server = serve({ fetch: w.t.app.fetch, port: PORT });
  console.log(`Journeyman company demo on http://localhost:${PORT}${built ? "" : "  (front end not built: run `npm run build` in web/)"}`);

  // Optional recording: every ledger event with the task records it changed.
  type Frame = { dt: number; event: Omit<EventRecord, "id" | "at">; bounties: Partial<BountyRecord>[] };
  const frames: Frame[] = [];
  let last = Date.now();
  const slim = ({ releaseSignature, refundSignature, settleTx, claimants, ...rest }: BountyRecord) => rest;
  w.t.store.onEvent((e) => {
    const now = Date.now();
    const { id, at, ...event } = e;
    frames.push({ dt: now - last, event, bounties: [] });
    last = now;
    // Records are patched around the log call, so attach them a moment later.
    const frame = frames.at(-1)!;
    queueMicrotask(() => (frame.bounties = w.t.store.list().map(slim)));
  });

  await new Promise((r) => setTimeout(r, Number(process.env.START_DELAY_MS ?? 3000)));
  await playCompany(w, PACE, (line) => {
    console.log(`\n▸ ${line}`);
    w.t.store.log("caption", line);
  });

  if (process.env.RECORD) {
    // Keep only what changed between frames.
    const seen = new Map<string, string>();
    for (const f of frames) {
      f.bounties = f.bounties.filter((b) => {
        const text = JSON.stringify({ ...b, updatedAt: 0 });
        if (seen.get(b.bountyId!) === text) return false;
        seen.set(b.bountyId!, text);
        return true;
      });
    }
    const final = w.t.store.list().map(slim);
    writeFileSync(process.env.RECORD, JSON.stringify({ repo: COMPANY_REPO, info: { network: "eip155:31337", explorerUrl: "", settler: "local", bountyLabel: "bounty" }, frames, final }));
    console.log(`\nsaved ${frames.length} frames to ${process.env.RECORD}`);
  }
  if (LOOP) await new Promise((r) => setTimeout(r, 8000));
  server.close();
} while (LOOP);

if (process.env.KEEP_OPEN === "1") await new Promise(() => {});
anvil.kill();
process.exit(0);
