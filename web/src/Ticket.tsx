import { motion } from "motion/react";
import { short, txUrl, type Bounty, type Info } from "./api";

/** One issue as a job ticket. The same ticket slides across columns as the job moves on. */
export function Ticket({ bounty: b, info }: { bounty: Bounty; info: Info }) {
  const paid = b.status === "released";
  const refunded = b.status === "refunded";
  const tx = txUrl(info, b.payoutTx ?? b.fundTx);

  return (
    <motion.article layoutId={b.bountyId} layout transition={{ type: "spring", stiffness: 420, damping: 36 }} className="ticket flex shrink-0 overflow-hidden">
      <div className="min-w-0 flex-1 py-3 pl-5 pr-3">
        <a href={b.issueUrl} target="_blank" rel="noreferrer" className="block truncate text-xs text-slate hover:underline">
          {b.repo.split("/")[1] ?? b.repo} #{b.issue}
        </a>
        <h3 className="mt-0.5 text-[15px] font-semibold leading-snug">{b.title}</h3>

        <dl className="mt-2 space-y-0.5 text-xs text-slate">
          {b.pr && (
            <Row label="Pull request">
              <a href={b.prUrl} target="_blank" rel="noreferrer" className="hover:underline">
                #{b.pr}
              </a>
            </Row>
          )}
          {b.worker && <Row label={paid ? "Paid to" : "Payout wallet"}>{short(b.worker)}</Row>}
          {!b.worker && b.funder && <Row label="Funded by">{short(b.funder)}</Row>}
          {tx && (
            <Row label={paid ? "Payout" : refunded ? "Refund" : "Escrow"}>
              <a href={tx} target="_blank" rel="noreferrer" className="hover:underline">
                {short(b.payoutTx ?? b.fundTx)}
              </a>
            </Row>
          )}
        </dl>
      </div>

      <div className={`flex w-[5.5rem] shrink-0 flex-col items-center justify-center border-l border-dashed px-2 text-center ${paid ? "border-paid/40 bg-paid-pale" : b.amount && !refunded ? "border-brass/40 bg-brass-pale" : "border-chalk-deep bg-chalk/50"}`}>
        {b.amount ? (
          <>
            <span className={`font-display text-2xl font-bold leading-none ${paid ? "text-paid" : refunded ? "text-slate line-through" : "text-brass"}`}>{b.amount}</span>
            <span className="mt-1 text-[11px] text-slate">USDC</span>
          </>
        ) : (
          <span className="text-[11px] leading-tight text-slate">No wage yet</span>
        )}
        {paid && <span className="stamp mt-2 rounded border-2 border-paid px-1.5 py-px text-[11px] font-semibold text-paid">Paid</span>}
      </div>
    </motion.article>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-1.5">
      <dt className="shrink-0">{label}</dt>
      <dd className="min-w-0 truncate font-medium text-denim-soft">{children}</dd>
    </div>
  );
}
