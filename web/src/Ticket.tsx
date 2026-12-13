import { motion } from "motion/react";
import { short, txUrl, type Bounty, type Info } from "./api";
import { TAG, type Tone } from "./App";

/** One issue as a card. The same card slides across columns as the job moves on. */
export function Ticket({ bounty: b, info, tone }: { bounty: Bounty; info: Info; tone: Tone }) {
  const paid = b.status === "released";
  const refunded = b.status === "refunded";
  const tx = txUrl(info, b.payoutTx ?? b.fundTx);

  return (
    <motion.article layoutId={b.bountyId} layout transition={{ type: "spring", stiffness: 420, damping: 36 }} className="card px-2.5 py-2">
      <h3 className="font-medium leading-snug">{b.title}</h3>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        {b.amount && <span className={`rounded px-1.5 py-0.5 font-medium tabular-nums ${TAG[tone]} ${refunded ? "line-through" : ""}`}>{b.amount} USDC</span>}
        <a href={b.issueUrl} target="_blank" rel="noreferrer" className="rounded bg-tag-gray/60 px-1.5 py-0.5 text-muted hover:bg-tag-gray">
          {b.repo.split("/")[1] ?? b.repo} #{b.issue}
        </a>
        {b.pr && (
          <a href={b.prUrl} target="_blank" rel="noreferrer" className="rounded bg-tag-gray/60 px-1.5 py-0.5 text-muted hover:bg-tag-gray">
            PR #{b.pr}
          </a>
        )}
      </div>

      {(b.worker || b.funder || tx) && (
        <dl className="mt-2 space-y-0.5 text-xs text-muted">
          {b.worker && <Row label={paid ? "Paid to" : "Payout wallet"}>{short(b.worker)}</Row>}
          {!b.worker && b.funder && <Row label="Funded by">{short(b.funder)}</Row>}
          {tx && (
            <Row label={paid ? "Payout" : refunded ? "Refund" : "Escrow"}>
              <a href={tx} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:decoration-muted">
                {short(b.payoutTx ?? b.fundTx)}
              </a>
            </Row>
          )}
        </dl>
      )}
    </motion.article>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-faint">{label}</dt>
      <dd className="min-w-0 truncate tabular-nums text-ink">{children}</dd>
    </div>
  );
}
