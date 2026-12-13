import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";

export type BountyStatus = "open" | "funded" | "in_review" | "released" | "refunded";

export interface BountyRecord {
  bountyId: `0x${string}`;
  repo: string;
  issue: number;
  title: string;
  issueUrl: string;
  status: BountyStatus;
  amount?: string; // USDC, human units
  funder?: `0x${string}`;
  deadline?: number;
  settleTx?: `0x${string}`;
  fundTx?: `0x${string}`;
  pr?: number;
  prUrl?: string;
  worker?: `0x${string}`;
  releaseSignature?: `0x${string}`;
  refundSignature?: `0x${string}`;
  payoutTx?: `0x${string}`;
  /** Task size from the issue form. */
  size?: "S" | "M" | "L";
  /** The kind of task, from the issue form's Kind field: bug, feature, docs, example. */
  role?: string;
  severity?: "critical" | "high" | "medium" | "low";
  /** Login of the author whose merged pull request was paid. */
  paidTo?: string;
  /** Who said they are working on it. A courtesy hold, not a lock. */
  claim?: { by: string; at: number; expiresAt: number };
  /** Everyone who has held a claim here. One claim per person per issue. */
  claimants?: string[];
  /** Open pull requests that say they fix this issue. */
  prs?: { number: number; author: string; url: string; wallet?: `0x${string}` }[];
  /** A merged pull request could not be paid yet, and why. */
  held?: "no_wallet" | "edited";
  /** When the issue was closed as "completed" with no payout yet (ms). */
  closedAt?: number;
  updatedAt: number;
}

export interface EventRecord {
  id: number;
  at: number;
  bountyId?: `0x${string}`;
  kind: string;
  message: string;
  tx?: `0x${string}`;
}

interface Snapshot {
  bounties: BountyRecord[];
  events: EventRecord[];
}

/**
 * What the board shows. The contract is the source of truth for money; this is
 * a read model (plus the GitHub context the chain doesn't know) kept in a JSON
 * file. Swap for Postgres behind the same methods when it needs to scale.
 */
export class Store {
  private bounties = new Map<string, BountyRecord>();
  private events: EventRecord[] = [];
  private nextEventId = 1;
  private listeners = new Set<(e: EventRecord) => void>();

  constructor(private readonly file?: string) {
    if (file && existsSync(file)) {
      const snap = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
      for (const b of snap.bounties) this.bounties.set(b.bountyId, b);
      this.events = snap.events;
      this.nextEventId = (this.events.at(-1)?.id ?? 0) + 1;
    }
  }

  get(bountyId: string) {
    return this.bounties.get(bountyId);
  }

  list() {
    return [...this.bounties.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  upsert(record: Omit<BountyRecord, "updatedAt">): BountyRecord {
    const next = { ...this.bounties.get(record.bountyId), ...record, updatedAt: Date.now() };
    this.bounties.set(record.bountyId, next);
    this.persist();
    return next;
  }

  patch(bountyId: string, fields: Partial<BountyRecord>): BountyRecord | undefined {
    const current = this.bounties.get(bountyId);
    if (!current) return undefined;
    const next = { ...current, ...fields, updatedAt: Date.now() };
    this.bounties.set(bountyId, next);
    this.persist();
    return next;
  }

  remove(bountyId: string) {
    this.bounties.delete(bountyId);
    this.persist();
  }

  log(kind: string, message: string, extra: { bountyId?: `0x${string}`; tx?: `0x${string}` } = {}): EventRecord {
    const event: EventRecord = { id: this.nextEventId++, at: Date.now(), kind, message, ...extra };
    this.events.push(event);
    if (this.events.length > 500) this.events.shift();
    this.persist();
    for (const l of this.listeners) l(event);
    return event;
  }

  recentEvents(sinceId = 0, limit = 100) {
    return this.events.filter((e) => e.id > sinceId).slice(-limit);
  }

  onEvent(listener: (e: EventRecord) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private persist() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const snap: Snapshot = { bounties: [...this.bounties.values()], events: this.events };
    writeFileSync(this.file, JSON.stringify(snap, null, 2));
  }
}
