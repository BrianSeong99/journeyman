import { AnimatePresence, motion } from "motion/react";
import { short, txUrl, type Info, type LedgerEvent } from "./api";
import { DOT, type Tone } from "./App";

const TONE: Record<string, Tone> = {
  funded: "yellow",
  in_review: "blue",
  release_signed: "blue",
  released: "green",
  refunded: "red",
  release_held: "red",
  settle_failed: "red",
  fund_failed_refunded: "red",
};

const time = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour12: false });

/** The running record of everything the server did, newest first. */
export function Ledger({ events, info }: { events: LedgerEvent[]; info: Info }) {
  const newestFirst = [...events].reverse();
  return (
    <aside aria-label="Ledger" className="hidden w-[300px] shrink-0 flex-col border-l border-line bg-[#fbfbfa] lg:flex">
      <h2 className="px-4 pb-2 pt-10 text-sm font-semibold">Ledger</h2>
      <ol className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {newestFirst.length === 0 && <li className="px-2 text-muted">Nothing yet. Label an issue “{info.bountyLabel ?? "bounty"}” to post the first job.</li>}
        <AnimatePresence initial={false}>
          {newestFirst.map((e) => {
            const url = txUrl(info, e.tx);
            return (
              <motion.li key={e.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="flex gap-2.5 rounded px-2 py-1.5 hover:bg-hover">
                <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${DOT[TONE[e.kind] ?? "gray"]}`} />
                <div className="min-w-0">
                  <p className="leading-snug">{e.message.replace(/^[\w.-]+\//, "").replace(/0x[a-fA-F0-9]{40}/g, (a) => short(a))}</p>
                  <p className="mt-0.5 text-xs tabular-nums text-faint">
                    {time(e.at)}
                    {url && (
                      <>
                        {"  "}
                        <a href={url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:text-muted">
                          {short(e.tx)}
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
