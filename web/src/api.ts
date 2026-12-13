import { useEffect, useRef, useState } from "react";
import { demoInfo, playDemo } from "./demo";

const DEMO = import.meta.env.VITE_DEMO === "1";

export type BountyStatus = "open" | "funded" | "in_review" | "released" | "refunded";

export interface Bounty {
  bountyId: string;
  repo: string;
  issue: number;
  title: string;
  issueUrl: string;
  status: BountyStatus;
  amount?: string;
  funder?: string;
  deadline?: number;
  fundTx?: string;
  pr?: number;
  prUrl?: string;
  worker?: string;
  payoutTx?: string;
  role?: string;
  size?: string;
  claim?: { by: string; at: number; expiresAt: number };
  prs?: { number: number; author: string; url: string; wallet?: string }[];
  held?: string;
  paidTo?: string;
  updatedAt: number;
}

export interface LedgerEvent {
  id: number;
  at: number;
  bountyId?: string;
  kind: string;
  message: string;
  tx?: string;
}

export interface Info {
  network?: string;
  escrow?: string;
  explorerUrl?: string;
  settler?: string;
  bountyLabel?: string;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return (await res.json()) as T;
}

/** Bounties, the ledger and server info, refreshed whenever the server reports an event. */
export function useBoard() {
  const [bounties, setBounties] = useState<Bounty[]>([]);
  const [events, setEvents] = useState<LedgerEvent[]>([]);
  const [info, setInfo] = useState<Info>({});
  const [error, setError] = useState<string | null>(null);
  const lastId = useRef(0);

  useEffect(() => {
    if (DEMO) {
      setInfo(demoInfo);
      return playDemo((b, e) => {
        setBounties(b);
        setEvents(e);
      });
    }
    let alive = true;

    const refresh = async () => {
      try {
        const [b, e] = await Promise.all([getJson<Bounty[]>("/api/bounties"), getJson<LedgerEvent[]>(`/api/events?since=${lastId.current}`)]);
        if (!alive) return;
        setBounties(b);
        if (e.length) {
          lastId.current = Math.max(lastId.current, e.at(-1)!.id);
          // Two refreshes can overlap and return the same events; keep each once.
          setEvents((prev) => {
            const have = new Set(prev.map((x) => x.id));
            return [...prev, ...e.filter((x) => !have.has(x.id))].slice(-200);
          });
        }
        setError(null);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "could not reach the server");
      }
    };

    void getJson<Info>("/api/info").then((i) => alive && setInfo(i)).catch(() => {});
    void refresh();

    // Live updates over SSE, with slow polling as the safety net.
    const stream = new EventSource("/api/stream");
    stream.addEventListener("event", () => void refresh());
    const timer = setInterval(() => void refresh(), 5000);

    return () => {
      alive = false;
      stream.close();
      clearInterval(timer);
    };
  }, []);

  return { bounties, events, info, error };
}

export const short = (hex?: string, head = 6, tail = 4) => (hex ? `${hex.slice(0, head)}…${hex.slice(-tail)}` : "");
export const txUrl = (info: Info, tx?: string) => (tx && info.explorerUrl ? `${info.explorerUrl.replace(/\/$/, "")}/tx/${tx}` : undefined);
