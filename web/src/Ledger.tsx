import { AnimatePresence, motion } from "motion/react";
import { short, txUrl, type Info, type LedgerEvent } from "./api";

const TONE: Record<string, string> = {
  funded: "bg-brass",
  released: "bg-paid",
  refunded: "bg-slate",
  release_held: "bg-held",
  settle_failed: "bg-held",
  fund_failed_refunded: "bg-held",
};

const time = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour12: false });

/** The running record of everything the server did, newest first. */
export function Ledger({ events, info }: { events: LedgerEvent[]; info: Info }) {
  const newestFirst = [...events].reverse();
  return (
    <aside aria-label="Ledger" className="hidden w-72 shrink-0 flex-col lg:flex border-l border-chalk-deep bg-white/60">
      <h2 className="border-b border-chalk-deep px-5 py-4 font-display text-xl font-bold">Ledger</h2>
      <ol className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {newestFirst.length === 0 && <li className="text-sm text-slate">Nothing yet. Label an issue with “{info.bountyLabel ?? "bounty"}” to post the first job.</li>}
        <AnimatePresence initial={false}>
          {newestFirst.map((e) => {
            const url = txUrl(info, e.tx);
            return (
              <motion.li key={e.id} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} className="flex gap-3 border-b border-chalk-deep/70 py-2.5 last:border-0">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE[e.kind] ?? "bg-chalk-deep"}`} />
                <div className="min-w-0">
                  <p className="text-sm leading-snug">{e.message.replace(/0x[a-fA-F0-9]{40}/g, (a) => short(a))}</p>
                  <p className="mt-0.5 text-xs text-slate">
                    {time(e.at)}
                    {url && (
                      <>
                        {" "}
                        <a href={url} target="_blank" rel="noreferrer" className="underline decoration-chalk-deep underline-offset-2 hover:decoration-denim">
                          {short(e.tx, 8, 6)}
                        </a>
                      </>
                    )}
                  </p>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
    </aside>
  );
}
