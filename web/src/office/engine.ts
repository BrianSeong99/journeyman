/**
 * Turns the task records and the ledger into an office you can watch: who is at
 * which desk, which ticket is where, and coins moving when money moves.
 * Positions are derived from the records, so a reload lands in the same place;
 * ledger events only add the flourishes (coins, speech bubbles).
 */
import type { Bounty, LedgerEvent } from "../api";
import { HUB, ROOMS, WORLD, desks, iso, roomOf, seatOf, type Pt, type Room } from "./layout";
import { background, boardSlot, lookFor, props, robot, ticket, type Look, type Pose, type Sprite } from "./sprites";

interface Actor {
  name: string;
  room?: Room;
  look: Look;
  pos: Pt;
  seat: Pt;
  path: Pt[];
  goal: string;
  picked: Set<string>;
  cheer: number;
  phase: number;
  working: boolean;
}
interface Paper {
  id: string;
  x: number;
  y: number;
  alpha: number;
  slot: number;
}
interface Coin {
  from: Pt;
  to: () => Pt;
  t: number;
  delay: number;
  done?: () => void;
}
export interface Label {
  id: string;
  x: number;
  y: number;
  text: string;
  kind: "name" | "bubble" | "sign" | "count";
  color?: string;
}

const SPEED = 5.2; // tiles per second
const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.02 && Math.abs(a.y - b.y) < 0.02;

export class Office {
  private bg = background();
  private actors = new Map<string, Actor>();
  private papers = new Map<string, Paper>();
  private coins: Coin[] = [];
  private bubbles: { key: string; at: () => Pt; text: string; until: number }[] = [];
  private bounties: Bounty[] = [];
  private lastEvent = 0;
  private primed = false;
  private time = 0;
  private stamp = 0;
  private founder: Actor;
  private backer: Actor;
  shipped = 0;

  constructor() {
    const fixed = (name: string, at: Pt, body: string): Actor => ({ name, look: lookFor(name, body), pos: { ...at }, seat: at, path: [], goal: "", picked: new Set(), cheer: 0, phase: 0, working: false });
    this.founder = fixed("triage", HUB.reviewer, "#2f3a5f");
    this.backer = fixed("sponsor", HUB.backer, "#d9a21b");
  }

  reset() {
    this.actors.clear();
    this.papers.clear();
    this.coins = [];
    this.bubbles = [];
    this.bounties = [];
    this.lastEvent = 0;
    this.primed = false;
    this.shipped = 0;
  }

  // ---- data in -----------------------------------------------------------

  sync(bounties: Bounty[], events: LedgerEvent[]) {
    const newest = events.at(-1)?.id ?? 0;
    if (newest < this.lastEvent || (bounties.length === 0 && this.bounties.length > 0)) this.reset();
    this.bounties = bounties;
    const live = this.primed;

    // Everyone who has touched a task works here.
    for (const b of bounties) {
      for (const name of [b.claim?.by, ...(b.prs ?? []).map((p) => p.author), b.paidTo]) if (name) this.hire(name, b.role, live);
    }
    for (const b of bounties) if (!this.papers.has(b.bountyId)) this.addPaper(b);
    for (const id of [...this.papers.keys()]) if (!bounties.some((b) => b.bountyId === id)) this.papers.delete(id);

    if (live) for (const e of events) if (e.id > this.lastEvent) this.react(e);
    this.lastEvent = Math.max(this.lastEvent, newest);
    this.shipped = bounties.filter((b) => b.status === "released").length;
    this.primed = true;
  }

  private hire(name: string, role: string | undefined, walkIn: boolean) {
    if (this.actors.has(name)) return;
    const room = roomOf(role);
    const taken = [...this.actors.values()].filter((a) => a.room === room).length;
    const desk = desks(room)[taken % 6]!;
    const seat = seatOf(desk);
    const actor: Actor = { name, room, look: lookFor(name, room.color), pos: walkIn ? { ...HUB.door } : { ...seat }, seat, path: [], goal: "", picked: new Set(), cheer: 0, phase: Math.random() * 10, working: false };
    this.actors.set(name, actor);
    if (walkIn) this.say(name, "hello!");
  }

  private addPaper(b: Bounty) {
    const used = new Set([...this.papers.values()].map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const at = b.status === "open" || b.status === "funded" ? boardSlot(slot) : this.paperTarget(b, slot);
    this.papers.set(b.bountyId, { id: b.bountyId, x: at.x, y: at.y, alpha: this.primed ? 0 : 1, slot });
  }

  private say(who: string, text: string, seconds = 2.4) {
    const at = () => {
      const a = who === "triage" ? this.founder : who === "sponsor" ? this.backer : this.actors.get(who);
      const p = a ? iso(a.pos.x, a.pos.y) : iso(HUB.boardStand.x, HUB.boardStand.y);
      return { x: p.x, y: p.y - 30 };
    };
    this.bubbles = this.bubbles.filter((b) => b.key !== who);
    this.bubbles.push({ key: who, at, text, until: this.time + seconds });
  }

  private react(e: LedgerEvent) {
    const b = this.bounties.find((x) => x.bountyId === e.bountyId);
    const vault = () => ({ x: iso(HUB.vault.x, HUB.vault.y).x, y: iso(HUB.vault.x, HUB.vault.y).y - 30 });
    const head = (a: Actor) => () => ({ x: iso(a.pos.x, a.pos.y).x, y: iso(a.pos.x, a.pos.y).y - 14 });
    const coins = (from: Pt, to: () => Pt, done?: () => void) => {
      for (let i = 0; i < 3; i++) this.coins.push({ from, to, t: 0, delay: i * 0.12, done: i === 2 ? done : undefined });
    };
    switch (e.kind) {
      case "funded":
        this.backer.cheer = 0.5;
        coins(head(this.backer)(), vault);
        this.say("sponsor", `${b?.amount ?? ""} USDC`);
        break;
      case "needs_info":
        this.say("triage", "no acceptance check?");
        break;
      case "claimed":
        if (b?.claim) this.say(b.claim.by, "/claim");
        break;
      case "claim_expired":
        this.say("triage", "claim expired");
        break;
      case "in_review": {
        const who = / by (\S+)$/.exec(e.message)?.[1];
        const n = /#(\d+) by /.exec(e.message)?.[1];
        if (who) this.say(who, `PR #${n}`);
        break;
      }
      case "pr_closed":
        this.say("triage", "closed");
        break;
      case "ci_pass":
        this.say("triage", "CI green");
        break;
      case "ci_fail":
        this.say("triage", e.message.includes("hidden") ? "hidden test fails" : e.message.includes("scope") ? "out of scope" : "CI red", 3);
        break;
      case "release_held":
        this.say("triage", "no payout wallet?");
        break;
      case "release_signed":
        this.stamp = 0.6;
        this.say("triage", "merged");
        break;
      case "released": {
        const a = b?.paidTo ? this.actors.get(b.paidTo) : undefined;
        if (!a) break;
        coins(vault(), head(a), () => {
          a.cheer = 1.1;
          this.say(a.name, `+${b?.amount} USDC`, 2.8);
        });
        break;
      }
      case "refunded":
        coins(vault(), head(this.backer));
        this.say("sponsor", "refunded");
        break;
    }
  }

  // ---- where things should be -------------------------------------------

  private reviewers() {
    return this.bounties.filter((b) => b.status === "in_review").flatMap((b) => (b.prs ?? []).map((p) => p.author));
  }

  private plan(a: Actor): { key: string; at: Pt } {
    const queue = this.reviewers();
    const place = queue.indexOf(a.name);
    if (place >= 0) return { key: `queue${place}`, at: { x: HUB.queue.x + (place % 4) * 0.8, y: HUB.queue.y + Math.floor(place / 4) * 0.7 } };
    const job = this.bounties.find((b) => b.status === "funded" && b.claim?.by === a.name);
    if (job && !a.picked.has(job.bountyId)) return { key: `board:${job.bountyId}`, at: { x: HUB.boardStand.x + 0.3, y: HUB.board.y0 + 0.4 + ((this.papers.get(job.bountyId)?.slot ?? 0) % HUB.board.cols) * 0.45 } };
    return { key: "seat", at: a.seat };
  }

  private route(from: Pt, to: Pt, lane: number): Pt[] {
    const inCorridor = (p: Pt) => p.y > 5 && p.y < 9;
    const pts: Pt[] = [];
    if (!inCorridor(from)) pts.push({ x: from.x, y: lane });
    if (!inCorridor(to)) pts.push({ x: to.x, y: lane });
    pts.push(to);
    return pts;
  }

  private paperTarget(b: Bounty, slot: number): Pt {
    if (b.status === "in_review" || b.held) {
      const i = this.bounties.filter((x) => x.status === "in_review" || x.held).findIndex((x) => x.bountyId === b.bountyId);
      const p = iso(HUB.reviewDesk.x, HUB.reviewDesk.y);
      return { x: p.x - 12 + (i % 5) * 6, y: p.y - 24 - Math.floor(i / 5) * 8 };
    }
    if (b.status === "released") return { x: iso(HUB.crate.x, HUB.crate.y).x, y: iso(HUB.crate.x, HUB.crate.y).y - 16 };
    if (b.status === "refunded") return { x: iso(HUB.door.x, HUB.door.y).x, y: iso(HUB.door.x, HUB.door.y).y - 20 };
    const holder = b.claim ? this.actors.get(b.claim.by) : undefined;
    if (holder?.picked.has(b.bountyId)) {
      const p = iso(holder.pos.x, holder.pos.y);
      return holder.working ? { x: p.x, y: p.y - 30 + Math.round(Math.sin(this.time * 4)) } : { x: p.x, y: p.y - 27 };
    }
    return boardSlot(slot);
  }

  // ---- one frame ---------------------------------------------------------

  update(dt: number) {
    this.time += dt;
    this.stamp = Math.max(0, this.stamp - dt);
    for (const a of [...this.actors.values(), this.founder, this.backer]) a.cheer = Math.max(0, a.cheer - dt);

    let lane = 0;
    for (const a of this.actors.values()) {
      const want = this.plan(a);
      if (want.key !== a.goal) {
        a.goal = want.key;
        a.path = this.route(a.pos, want.at, HUB.lane - 0.9 + (lane++ % 5) * 0.45);
      }
      let step = SPEED * dt;
      while (step > 0 && a.path.length) {
        const next = a.path[0]!;
        const dist = Math.hypot(next.x - a.pos.x, next.y - a.pos.y);
        if (dist <= step) {
          a.pos = { ...next };
          a.path.shift();
          step -= dist;
        } else {
          a.pos.x += ((next.x - a.pos.x) / dist) * step;
          a.pos.y += ((next.y - a.pos.y) / dist) * step;
          step = 0;
        }
      }
      if (!a.path.length && a.goal.startsWith("board:")) a.picked.add(a.goal.slice(6));
      a.working = !a.path.length && same(a.pos, a.seat) && this.bounties.some((b) => b.status === "funded" && b.claim?.by === a.name);
    }

    for (const b of this.bounties) {
      const p = this.papers.get(b.bountyId);
      if (!p) continue;
      const to = this.paperTarget(b, p.slot);
      const ease = 1 - Math.pow(0.0015, dt);
      p.x += (to.x - p.x) * ease;
      p.y += (to.y - p.y) * ease;
      const arrived = Math.abs(to.x - p.x) < 1.5 && Math.abs(to.y - p.y) < 1.5;
      const gone = (b.status === "released" || b.status === "refunded") && arrived;
      p.alpha = Math.max(0, Math.min(1, p.alpha + (gone ? -dt * 3 : dt * 3)));
    }

    for (const c of this.coins) {
      if (c.delay > 0) c.delay -= dt;
      else c.t += dt / 0.75;
      if (c.t >= 1) c.done?.();
    }
    this.coins = this.coins.filter((c) => c.t < 1);
    this.bubbles = this.bubbles.filter((b) => b.until > this.time);
  }

  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number) {
    const P = props();
    ctx.drawImage(this.bg, ox, oy);
    const items: { depth: number; draw: () => void }[] = [];
    const blit = (s: Sprite, at: Pt, lift = 0) => ctx.drawImage(s.canvas, ox + at.x - Math.round(s.ax), oy + at.y - s.ay - lift);
    const put = (s: Sprite, x: number, y: number, bias = 0) => items.push({ depth: x + y + bias, draw: () => blit(s, iso(x, y)) });

    for (const room of ROOMS) for (const d of desks(room)) put(P[`desk:${room.key}`]!, d.x, d.y);
    put(P.vault!, HUB.vault.x, HUB.vault.y);
    put(P.review!, HUB.reviewDesk.x, HUB.reviewDesk.y);
    put(P.crate!, HUB.crate.x, HUB.crate.y);
    for (const [x, y] of [[19.4, 0.6], [0.6, 13.4], [10, 13.4], [19.4, 13.4], [12.6, 5.5], [9.5, 4.4], [10.5, 9.6]] as const) put(P.plant!, x, y);

    const actor = (a: Actor, tag: boolean) => {
      const moving = a.path.length > 0;
      const beat = Math.floor((this.time + a.phase) * 8) % 2;
      const pose: Pose = a.cheer > 0 ? "cheer" : moving ? (beat ? "walk1" : "walk2") : a.working ? (beat ? "type1" : "stand") : (this.time + a.phase) % 4 < 0.15 ? "blink" : "stand";
      const hop = a.cheer > 0 ? Math.round(Math.abs(Math.sin(a.cheer * 12)) * 5) : moving && beat ? 1 : 0;
      items.push({
        depth: a.pos.x + a.pos.y,
        draw: () => {
          const p = iso(a.pos.x, a.pos.y);
          blit(P.shadow!, p);
          blit(robot(a.look, pose), p, hop);
        },
      });
      void tag;
    };
    for (const a of this.actors.values()) actor(a, true);
    actor({ ...this.founder, working: this.reviewers().length > 0, cheer: this.stamp }, false);
    actor(this.backer, false);

    items.sort((a, b) => a.depth - b.depth);
    for (const item of items) item.draw();

    for (const b of this.bounties) {
      const p = this.papers.get(b.bountyId);
      if (!p || p.alpha <= 0) continue;
      ctx.globalAlpha = p.alpha;
      const s = ticket(roomOf(b.role).color, b.amount ? "funded" : "plain");
      ctx.drawImage(s.canvas, ox + Math.round(p.x) - 4, oy + Math.round(p.y) - 5);
      ctx.globalAlpha = 1;
    }
    for (const c of this.coins) {
      if (c.delay > 0) continue;
      const to = c.to();
      const x = c.from.x + (to.x - c.from.x) * c.t;
      const y = c.from.y + (to.y - c.from.y) * c.t - Math.sin(c.t * Math.PI) * 46;
      ctx.drawImage(P.coin!.canvas, ox + Math.round(x) - 3, oy + Math.round(y) - 3);
    }
  }

  /** Text that sits over the picture: signs, names, speech. Positions are in world pixels. */
  labels(): Label[] {
    const out: Label[] = [];
    for (const room of ROOMS) {
      const p = room.y0 === 0 ? iso(room.x0 + room.w / 2, room.y0) : iso(room.x0 + room.w / 2, room.y0 + 5);
      out.push({ id: `sign:${room.key}`, x: p.x, y: room.y0 === 0 ? p.y - 44 : p.y + 6, text: room.name, kind: "sign", color: room.color });
    }
    const board = boardSlot(3);
    out.push({ id: "sign:board", x: board.x, y: board.y + 24, text: "Job board", kind: "sign", color: "#7a5a3a" });
    const v = iso(HUB.vault.x, HUB.vault.y);
    const locked = this.bounties.filter((b) => b.status === "funded" || b.status === "in_review").reduce((n, b) => n + Number(b.amount ?? 0), 0);
    out.push({ id: "count:vault", x: v.x, y: v.y - 52, text: `Escrow ${trim(locked)}`, kind: "count" });
    const c = iso(HUB.crate.x, HUB.crate.y);
    out.push({ id: "count:crate", x: c.x, y: c.y - 30, text: `Fixed ${this.shipped}`, kind: "count" });
    for (const a of [...this.actors.values(), this.founder, this.backer]) {
      const p = iso(a.pos.x, a.pos.y);
      out.push({ id: `name:${a.name}`, x: p.x, y: p.y + 2, text: a.name, kind: "name" });
    }
    for (const b of this.bubbles) out.push({ id: `say:${b.key}`, ...b.at(), text: b.text, kind: "bubble" });
    return out;
  }

  get size() {
    return WORLD;
  }
}

export const trim = (n: number) => (n === 0 ? "0" : n.toFixed(5).replace(/0+$/, "").replace(/\.$/, ""));
