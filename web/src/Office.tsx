import { useEffect, useMemo, useRef } from "react";
import type { Bounty, Info, LedgerEvent } from "./api";
import { Office as Engine, trim, type Label } from "./office/engine";
import { KINDS, bodyColor } from "./office/layout";

/** The office: a pixel canvas for the room, with crisp text laid over it. */
export function Office({ bounties, events, info, error, embedded = false }: { bounties: Bounty[]; events: LedgerEvent[]; info: Info; error: string | null; embedded?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine>(null);
  engine.current ??= new Engine();

  useEffect(() => engine.current!.sync(bounties, events), [bounties, events]);

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    const nodes = new Map<string, HTMLDivElement>();
    let raf = 0;
    let last = performance.now();
    let scale = 1;
    let ox = 0;
    let oy = 0;

    const fit = () => {
      const box = frame.current!.getBoundingClientRect();
      const world = engine.current!.size;
      const exact = Math.min(box.width / world.w, box.height / world.h);
      scale = exact >= 1 ? Math.floor(exact) : exact;
      c.width = Math.ceil(box.width / scale);
      c.height = Math.ceil(box.height / scale);
      c.style.width = `${c.width * scale}px`;
      c.style.height = `${c.height * scale}px`;
      ox = Math.floor((c.width - world.w) / 2);
      oy = Math.floor((c.height - world.h) / 2);
      (frame.current!.parentElement as HTMLElement).style.setProperty("--px", `${Math.max(1, scale)}`);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(frame.current!);
    fit();

    const place = (labels: Label[]) => {
      const seen = new Set<string>();
      for (const l of labels) {
        seen.add(l.id);
        let node = nodes.get(l.id);
        if (!node) {
          node = document.createElement("div");
          node.className = `office-label office-${l.kind}`;
          overlay.current!.appendChild(node);
          nodes.set(l.id, node);
        }
        if (node.textContent !== l.text) node.textContent = l.text;
        if (l.color) node.style.setProperty("--tone", l.color);
        node.style.transform = `translate(${Math.round((l.x + ox) * scale)}px, ${Math.round((l.y + oy) * scale)}px) translate(-50%, ${l.kind === "bubble" ? "-100%" : "0"})`;
      }
      for (const [id, node] of nodes) {
        if (seen.has(id)) continue;
        node.remove();
        nodes.delete(id);
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      engine.current!.update(dt);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      engine.current!.draw(ctx, ox, oy);
      place(engine.current!.labels());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      for (const node of nodes.values()) node.remove();
    };
  }, []);

  const stats = useMemo(() => {
    const sum = (list: Bounty[]) => list.reduce((n, b) => n + Number(b.amount ?? 0), 0);
    const paid = bounties.filter((b) => b.status === "released");
    const pay = new Map<string, { total: number; role?: string }>();
    for (const b of paid) if (b.paidTo) pay.set(b.paidTo, { total: (pay.get(b.paidTo)?.total ?? 0) + Number(b.amount ?? 0), role: b.role });
    return {
      escrow: sum(bounties.filter((b) => b.status === "funded" || b.status === "in_review")),
      paid: sum(paid),
      open: bounties.filter((b) => b.status !== "released" && b.status !== "refunded").length,
      shipped: paid.length,
      payroll: [...pay.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 6),
    };
  }, [bounties]);

  const caption = [...events].reverse().find((e) => e.kind === "caption");
  const feed = events.filter((e) => e.kind !== "caption").slice(-4);
  const network = info.network === "eip155:5042002" ? "Arc testnet" : info.network === "eip155:31337" ? "local chain" : (info.network ?? "");
  const repo = bounties[0]?.repo;

  return (
    <div className="office">
      <div ref={frame} className="office-stage">
        <canvas ref={canvas} />
        <div ref={overlay} className="office-overlay" />
      </div>

      <header className="office-panel office-title">
        <h1>Journeyman</h1>
        <p>Open-source tasks, paid on merge</p>
        {!embedded && <a href="#board">Open the board</a>}
        <span>{embedded ? "" : " · "}{network || "Arc"}</span>
      <ul className="office-legend" aria-label="Ticket colours">
          {Object.values(KINDS).map((k) => (
            <li key={k.name}>
              <span className="office-chip" style={{ background: k.color }} />
              {k.name}
            </li>
          ))}
        </ul>
      </header>

      <dl className="office-panel office-stats">
        <div>
          <dt>In escrow</dt>
          <dd>{trim(stats.escrow)}</dd>
        </div>
        <div>
          <dt>Paid out</dt>
          <dd>{trim(stats.paid)}</dd>
        </div>
        <div>
          <dt>Open tasks</dt>
          <dd>{stats.open}</dd>
        </div>
        <div>
          <dt>Merged</dt>
          <dd>{stats.shipped}</dd>
        </div>
      </dl>

      <section className="office-panel office-feed" aria-label="Ledger">
        <h2>Ledger</h2>
        {feed.length === 0 && <p>Waiting for the first task.</p>}
        <ol>
          {feed.map((e) => (
            <li key={e.id}>{e.message.replace(/^[\w.-]+\/[\w.-]+/, "").replace(/0x([0-9a-fA-F]{4})[0-9a-fA-F]{32,}([0-9a-fA-F]{4})/g, "0x$1…$2")}</li>
          ))}
        </ol>
      </section>

      <section className="office-panel office-payroll" aria-label="Contributors">
        <h2>Contributors, USDC earned</h2>
        {stats.payroll.length === 0 && <p>Nobody has been paid yet.</p>}
        <ol>
          {stats.payroll.map(([name, p]) => (
            <li key={name}>
              <span className="office-chip" style={{ background: bodyColor(name) }} />
              <span>{name}</span>
              <b>{trim(p.total)}</b>
            </li>
          ))}
        </ol>
      </section>

      {caption && (
        <p key={caption.id} className="office-caption">
          {caption.message}
        </p>
      )}
      {error && (
        <p role="alert" className="office-caption office-error">
          Can't reach the Journeyman server ({error}).
        </p>
      )}
    </div>
  );
}
