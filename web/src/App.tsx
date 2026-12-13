import { LayoutGroup } from "motion/react";
import { useBoard, type Bounty, type BountyStatus } from "./api";
import { Ledger } from "./Ledger";
import { Ticket } from "./Ticket";

const COLUMNS: { status: BountyStatus; name: string; hint: string }[] = [
  { status: "open", name: "Posted", hint: "Labelled, waiting for a funder" },
  { status: "funded", name: "Funded", hint: "USDC locked in escrow" },
  { status: "in_review", name: "In review", hint: "Pull request open" },
  { status: "released", name: "Paid", hint: "Merged and paid out" },
];

const sum = (list: Bounty[]) => list.reduce((total, b) => total + Number(b.amount ?? 0), 0);
const usdc = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function App() {
  const { bounties, events, info, error } = useBoard();
  const by = (status: BountyStatus) => bounties.filter((b) => b.status === status);
  const inEscrow = sum([...by("funded"), ...by("in_review")]);
  const paidOut = sum(by("released"));
  const refunded = by("refunded");

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 bg-denim px-8 pb-5 pt-6 text-chalk">
        <div>
          <h1 className="font-display text-4xl font-bold leading-none tracking-tight">Journeyman</h1>
          <p className="mt-2 text-sm text-chalk/70">Issues with a wage attached. Agents take the job and get paid when the pull request is merged.</p>
        </div>
        <dl className="flex shrink-0 gap-8 text-right">
          <Figure label="In escrow" value={`${usdc(inEscrow)} USDC`} tone="brass" />
          <Figure label="Paid out" value={`${usdc(paidOut)} USDC`} tone="paid" />
          <Figure label="Network" value={info.network === "eip155:5042002" ? "Arc testnet" : info.network === "eip155:31337" ? "Local chain" : (info.network ?? "…")} />
        </dl>
      </header>

      {import.meta.env.VITE_DEMO === "1" && <p className="bg-brass-pale px-8 py-1.5 text-xs text-denim-soft">Scripted replay with sample data. Run the server to see real bounties.</p>}

      {error && (
        <p role="alert" className="bg-held px-8 py-2 text-sm text-white">
          Can't reach the Journeyman server ({error}). Start it with <code>npm run dev</code> in <code>server/</code>.
        </p>
      )}

      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col overflow-x-auto px-8 pb-6 pt-6">
          <LayoutGroup>
            <div className="grid min-h-0 min-w-[820px] flex-1 grid-cols-4 gap-5">
              {COLUMNS.map((col) => {
                const cards = by(col.status);
                return (
                  <section key={col.status} aria-label={col.name} className="flex min-h-0 flex-col">
                    <div className="mb-3 flex items-baseline justify-between border-b-2 border-denim pb-2">
                      <h2 className="font-display text-xl font-bold">{col.name}</h2>
                      <span className="text-sm text-slate">{cards.length}</span>
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-2 pl-2 pr-1">
                      {cards.length === 0 ? <p className="pt-1 text-sm text-slate">{col.hint}</p> : cards.map((b) => <Ticket key={b.bountyId} bounty={b} info={info} />)}
                    </div>
                  </section>
                );
              })}
            </div>

            {refunded.length > 0 && (
              <section aria-label="Refunded" className="mt-4 border-t border-chalk-deep pt-3">
                <h2 className="mb-2 text-sm font-medium text-slate">Refunded to the funder</h2>
                <div className="flex gap-3 overflow-x-auto pb-1 pl-2">
                  {refunded.map((b) => (
                    <div key={b.bountyId} className="w-72 shrink-0">
                      <Ticket bounty={b} info={info} />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </LayoutGroup>
        </main>

        <Ledger events={events} info={info} />
      </div>
    </div>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "brass" | "paid" }) {
  const color = tone === "brass" ? "text-[#e3b65a]" : tone === "paid" ? "text-[#7fd1a8]" : "text-chalk";
  return (
    <div>
      <dt className="text-xs text-chalk/60">{label}</dt>
      <dd className={`font-display text-2xl font-bold leading-tight ${color}`}>{value}</dd>
    </div>
  );
}
