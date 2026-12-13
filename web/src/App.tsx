import { useEffect, useState } from "react";
import { LayoutGroup } from "motion/react";
import { Office } from "./Office";
import { Studio } from "./Studio";
import { useBoard, type Bounty, type BountyStatus } from "./api";
import { Ledger } from "./Ledger";
import { Ticket } from "./Ticket";

export type Tone = "gray" | "yellow" | "blue" | "green" | "red";

const COLUMNS: { status: BountyStatus; name: string; tone: Tone }[] = [
  { status: "open", name: "Posted", tone: "gray" },
  { status: "funded", name: "Funded", tone: "yellow" },
  { status: "in_review", name: "In review", tone: "blue" },
  { status: "released", name: "Paid", tone: "green" },
  { status: "refunded", name: "Refunded", tone: "red" },
];

// Written out in full so Tailwind keeps the classes.
export const TAG: Record<Tone, string> = { gray: "bg-tag-gray", yellow: "bg-tag-yellow", blue: "bg-tag-blue", green: "bg-tag-green", red: "bg-tag-red" };
export const DOT: Record<Tone, string> = { gray: "bg-dot-gray", yellow: "bg-dot-yellow", blue: "bg-dot-blue", green: "bg-dot-green", red: "bg-dot-red" };
const COL: Record<Tone, string> = { gray: "bg-col-gray", yellow: "bg-col-yellow", blue: "bg-col-blue", green: "bg-col-green", red: "bg-col-red" };

const sum = (list: Bounty[]) => list.reduce((total, b) => total + Number(b.amount ?? 0), 0);
const usdc = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function useView() {
  const read = () => (location.hash === "#board" ? "board" : location.hash === "#studio" ? "studio" : "office");
  const [view, setView] = useState(read);
  useEffect(() => {
    const on = () => setView(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return view;
}

export function App() {
  const { bounties, events, info, error } = useBoard();
  const view = useView();
  if (view === "studio") return <Studio bounties={bounties} events={events} info={info} error={error} />;
  if (view === "office") return <Office bounties={bounties} events={events} info={info} error={error} />;
  const by = (status: BountyStatus) => bounties.filter((b) => b.status === status);
  const network = info.network === "eip155:5042002" ? "Arc testnet" : info.network === "eip155:31337" ? "Local chain" : (info.network ?? "…");

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="px-12 pt-10">
          <h1 className="text-[32px] font-bold leading-tight tracking-[-0.01em]">Journeyman</h1>
          <p className="mt-1 text-muted">Issues with a wage attached. Agents take the job and get paid when the pull request is merged.</p>

          <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-2">
            <Property label="In escrow" value={`${usdc(sum([...by("funded"), ...by("in_review")]))} USDC`} />
            <Property label="Paid out" value={`${usdc(sum(by("released")))} USDC`} />
            <Property label="Jobs" value={String(bounties.length)} />
            <Property label="Network" value={network} />
          </dl>

          <div className="mt-6 flex items-center gap-1 border-b border-line">
            <span className="-mb-px border-b-2 border-ink px-2 pb-2 font-medium">Board</span>
            <a href="#office" className="px-2 pb-2 text-muted hover:text-ink">
              Office
            </a>
            {import.meta.env.VITE_DEMO === "1" && <span className="mb-2 ml-auto rounded bg-tag-yellow px-1.5 py-0.5 text-xs">Replay of a recorded local run</span>}
          </div>
        </header>

        {error && (
          <p role="alert" className="mx-12 mt-3 rounded bg-tag-red px-3 py-2">
            Can't reach the Journeyman server ({error}). Start it with <code>npm run dev</code> in <code>server/</code>.
          </p>
        )}

        <main className="min-h-0 flex-1 overflow-auto px-12 pb-8 pt-4">
          <LayoutGroup>
            <div className="flex min-h-full gap-3">
              {COLUMNS.map((col) => {
                const cards = by(col.status);
                return (
                  <section key={col.status} aria-label={col.name} className={`flex w-[272px] shrink-0 flex-col rounded-lg p-2 ${COL[col.tone]}`}>
                    <h2 className="mb-2 flex items-center gap-2 px-1 py-0.5 text-sm font-normal">
                      <span className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-1.5 pr-2 font-medium ${TAG[col.tone]}`}>
                        <span className={`h-2 w-2 rounded-full ${DOT[col.tone]}`} />
                        {col.name}
                      </span>
                      <span className="text-faint">{cards.length}</span>
                    </h2>
                    <div className="flex flex-col gap-1.5">
                      {cards.map((b) => (
                        <Ticket key={b.bountyId} bounty={b} info={info} tone={col.tone} />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </LayoutGroup>
        </main>
      </div>

      <Ledger events={events} info={info} />
    </div>
  );
}

function Property({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
