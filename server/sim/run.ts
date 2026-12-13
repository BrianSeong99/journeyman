/**
 * Runs many tasks through the real server at once and checks where every unit
 * of money ended up.
 *
 *   npm run sim                      # 150 stories, seed 1
 *   SEED=7 STORIES=400 npm run sim
 */
import type { ChildProcess } from "node:child_process";
import { pathToFileURL } from "node:url";
import { STAGE_LABELS } from "../src/service.js";
import { startAnvil } from "../test/helpers.js";
import { STORIES, type Ctx, type Outcome, type Story } from "./stories.js";
import { REPO, UNIT, World } from "./world.js";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimResult {
  seed: number;
  stories: number;
  issues: number;
  byStory: { name: string; rule: string; runs: number; failures: number }[];
  failures: string[];
  http: Record<string, number>;
  money: { fundedUnits: number; paidUnits: number; refundedUnits: number; leftInEscrow: string; serverWalletDelta: string };
  comments: { total: number; maxPerThread: number; edits: number };
  sweeps: { claimsExpired: number; refunded: number };
  seconds: number;
}

export async function runSimulation(o: { seed?: number; stories?: number; port?: number; batch?: number } = {}): Promise<SimResult> {
  const seed = o.seed ?? 1;
  const total = o.stories ?? 150;
  const batchSize = o.batch ?? 12;
  const port = o.port ?? 8590;
  const rng = mulberry32(seed);
  const started = Date.now();

  const anvil: ChildProcess = await startAnvil(port);
  try {
    const w = await World.create(port, rng);
    const failures: string[] = [];
    const runs = new Map<string, { runs: number; failures: number }>();
    const outcomes: { story: string; id: string; o: Outcome }[] = [];
    const sweeps = { claimsExpired: 0, refunded: 0 };
    const serverBefore = await w.balance(w.t.accounts.server.address);
    const fundersBefore = new Map<string, bigint>();
    for (const f of w.funders) fundersBefore.set(f.address, await w.balance(f.address));

    // Every story at least once, then weighted at random.
    const weighted = STORIES.flatMap((s) => Array<Story>(s.weight).fill(s));
    const picks: Story[] = [...STORIES];
    while (picks.length < total) picks.push(weighted[Math.floor(rng() * weighted.length)]!);
    picks.length = Math.max(total, STORIES.length);
    picks.sort(() => rng() - 0.5);

    let serial = 0;
    for (let at = 0; at < picks.length; at += batchSize) {
      const batch = picks.slice(at, at + batchSize).map((story) => {
        const id = `s${++serial}`;
        const stat = runs.get(story.name) ?? { runs: 0, failures: 0 };
        runs.set(story.name, stat);
        stat.runs++;
        const ctx: Ctx = {
          w,
          id,
          funder: w.funders[Math.floor(rng() * w.funders.length)]!,
          units: 1 + Math.floor(rng() * 20),
          state: {},
          agent: (role) => ({ login: `${role}-${id}`, wallet: w.wallet(`${id}:${role}`) }),
          check(ok, what) {
            if (ok) return;
            stat.failures++;
            failures.push(`[${id} ${story.name}] ${what}`);
          },
        };
        return { story, ctx, stat };
      });
      const part = async (which: "first" | "later") =>
        Promise.all(
          batch.map(async ({ story, ctx, stat }) => {
            try {
              await story[which]?.(ctx);
            } catch (err) {
              stat.failures++;
              failures.push(`[${ctx.id} ${story.name}] threw in ${which}: ${(err as Error).message.split("\n")[0]}`);
            }
          }),
        );
      await part("first");
      const swept = await w.advance(25 * 3_600_000);
      sweeps.claimsExpired += swept.claimsExpired;
      sweeps.refunded += swept.refunded;
      await part("later");
      await w.advance(5 * 60_000);
      for (const { story, ctx } of batch) for (const out of story.outcome(ctx)) outcomes.push({ story: story.name, id: ctx.id, o: out });
    }

    // ---- where did the money end up? ---------------------------------------
    const fail = (what: string) => failures.push(`[ledger] ${what}`);
    const money = { fundedUnits: 0, paidUnits: 0, refundedUnits: 0 };
    const spent = new Map<string, bigint>();
    let escrowShould = 0n;
    for (const { story, id, o: out } of outcomes) {
      const tag = `${id} ${story} #${out.issue}`;
      const chain = await w.chain(out.issue);
      const record = w.record(out.issue);
      const amount = BigInt(out.units) * UNIT;
      if (chain.status !== out.chain) fail(`${tag}: escrow is ${chain.status}, expected ${out.chain}`);
      if (out.chain !== "none") {
        money.fundedUnits += out.units;
        if (chain.amount !== amount) fail(`${tag}: escrow amount ${chain.amount}, expected ${amount}`);
        if (out.funder && chain.funder.toLowerCase() !== out.funder.toLowerCase()) fail(`${tag}: wrong funder on record`);
      }
      if (out.chain === "funded") escrowShould += amount;
      if (out.chain === "released") {
        money.paidUnits += out.units;
        spent.set(out.funder!, (spent.get(out.funder!) ?? 0n) + amount);
      }
      if (out.chain === "refunded") money.refundedUnits += out.units;

      // The board and the labels must tell the same story as the chain.
      const want = { none: record ? "open" : undefined, funded: undefined, released: "released", refunded: "refunded" }[out.chain];
      if (out.chain !== "funded" && record?.status !== want) fail(`${tag}: board says ${record?.status}, chain says ${out.chain}`);
      const stage = w.stage(out.issue);
      const wantStage = out.chain === "released" ? "paid" : out.chain === "refunded" ? "refunded" : out.chain === "none" ? "" : undefined;
      if (stage.length > 1) fail(`${tag}: more than one stage label: ${stage}`);
      if (wantStage !== undefined && stage.join() !== wantStage) fail(`${tag}: label "${stage}", expected "${wantStage}"`);
      for (const who of out.unpaid ?? []) if ((await w.balance(who)) !== 0n) fail(`${tag}: ${who} was paid and should not have been`);
    }
    // Wallets are per story, so sum what each should hold across that story's issues.
    const owed = new Map<string, { candidates: string[]; amount: bigint; tag: string }>();
    for (const { story, id, o: out } of outcomes) {
      if (!out.paidToOneOf) continue;
      const key = [...out.paidToOneOf].sort().join();
      const entry = owed.get(key) ?? { candidates: out.paidToOneOf, amount: 0n, tag: `${id} ${story}` };
      entry.amount += BigInt(out.units) * UNIT;
      owed.set(key, entry);
    }
    for (const { candidates, amount, tag } of owed.values()) {
      const balances = await Promise.all(candidates.map((a) => w.balance(a as `0x${string}`)));
      const sum = balances.reduce((a, b) => a + b, 0n);
      if (sum !== amount || balances.filter((b) => b > 0n).length !== 1) fail(`${tag}: payout wallets hold ${balances}, expected exactly one to hold ${amount}`);
    }
    for (const f of w.funders) {
      const delta = fundersBefore.get(f.address)! - (await w.balance(f.address));
      if (delta !== (spent.get(f.address) ?? 0n)) fail(`funder ${f.address} is down ${delta}, should be down ${spent.get(f.address) ?? 0n}`);
    }
    const escrowHolds = await w.balance(w.t.escrowAddress);
    if (escrowHolds !== escrowShould) fail(`escrow holds ${escrowHolds}, should hold ${escrowShould}`);
    const serverDelta = (await w.balance(w.t.accounts.server.address)) - serverBefore;
    if (serverDelta !== 0n) fail(`server wallet changed by ${serverDelta}; it should only pass money through`);
    for (const [key, count] of w.http) if (/ 5\d\d$/.test(key)) fail(`${count} responses were "${key}"`);

    // ---- how noisy was the bot? -------------------------------------------
    const threads = new Map<number, number>();
    for (const c of w.t.github.comments) threads.set(c.number, (threads.get(c.number) ?? 0) + 1);
    const maxPerThread = Math.max(0, ...threads.values());
    if (maxPerThread > 5) fail(`the bot posted ${maxPerThread} comments in one thread`);
    for (const [key, issue] of w.t.github.issues) {
      const stages = issue.labels.filter((l) => (STAGE_LABELS as readonly string[]).includes(l));
      if (stages.length > 1) fail(`${key} carries ${stages}`);
    }

    return {
      seed,
      stories: picks.length,
      issues: w.t.github.issues.size,
      byStory: STORIES.map((s) => ({ name: s.name, rule: s.rule, ...(runs.get(s.name) ?? { runs: 0, failures: 0 }) })),
      failures,
      http: Object.fromEntries([...w.http].sort()),
      money: { ...money, leftInEscrow: escrowHolds.toString(), serverWalletDelta: serverDelta.toString() },
      comments: { total: w.t.github.comments.length, maxPerThread, edits: w.t.github.comments.reduce((a, c) => a + c.edits, 0) },
      sweeps,
      seconds: Math.round((Date.now() - started) / 100) / 10,
    };
  } finally {
    anvil.kill();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const result = await runSimulation({ seed: Number(process.env.SEED ?? 1), stories: Number(process.env.STORIES ?? 150) });
  console.log(`\nJourneyman simulation on ${REPO}: seed ${result.seed}, ${result.stories} stories, ${result.issues} issues, ${result.seconds}s\n`);
  for (const s of result.byStory) console.log(`  ${s.failures ? "FAIL" : " ok "}  ${String(s.runs).padStart(3)}x  ${s.name}`);
  console.log(`\n  money (units of 0.00001 USDC): funded ${result.money.fundedUnits}, paid ${result.money.paidUnits}, refunded ${result.money.refundedUnits}, left in escrow ${result.money.leftInEscrow}, server wallet change ${result.money.serverWalletDelta}`);
  console.log(`  bot comments: ${result.comments.total} posted, ${result.comments.edits} edits in place, at most ${result.comments.maxPerThread} in one thread`);
  console.log(`  housekeeping: ${result.sweeps.claimsExpired} claims expired, ${result.sweeps.refunded} refunds after the grace period`);
  console.log(`  responses: ${JSON.stringify(result.http)}`);
  if (result.failures.length) {
    console.log(`\n  ${result.failures.length} FAILURES`);
    for (const f of result.failures.slice(0, 40)) console.log(`   - ${f}`);
    process.exitCode = 1;
  } else console.log(`\n  every check passed`);
  console.log("\nJSON " + JSON.stringify(result));
}
