import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DOT, TAG, type Tone } from "./App";
import { txUrl, type Bounty, type Info, type LedgerEvent } from "./api";
import { Office } from "./Office";

interface Proposal {
  by: string;
  style: string;
  text: string;
  url?: string;
}
interface Task {
  repo: string;
  issue: number;
  title: string;
  body: string;
  url: string;
  state: "new" | "funded" | "proposing" | "proposed" | "working" | "review" | "paid" | "failed";
  reward?: string;
  proposals: Proposal[];
  assignee?: string;
  pull?: { number: number; url: string; summary?: string };
  error?: string;
}
interface Mode {
  live: boolean;
  contributors: { name: string; style: string }[];
}
interface Message {
  id: number;
  from: "bot" | "you";
  body: ReactNode;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${path} answered ${res.status}`);
  return data;
}
const id = (t: Pick<Task, "repo" | "issue">) => `${t.repo}#${t.issue}`;

const STATES: Record<Task["state"], { label: string; tone: Tone }> = {
  new: { label: "Not funded", tone: "gray" },
  funded: { label: "Funded", tone: "yellow" },
  proposing: { label: "Collecting proposals", tone: "yellow" },
  proposed: { label: "Pick a proposal", tone: "blue" },
  working: { label: "In progress", tone: "blue" },
  review: { label: "Ready to merge", tone: "blue" },
  paid: { label: "Paid", tone: "green" },
  failed: { label: "Stopped", tone: "red" },
};

/** Chat on the left to put an issue up for work; the board on the right to run it. */
export function Studio({ bounties, events, info, error }: { bounties: Bounty[]; events: LedgerEvent[]; info: Info; error: string | null }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [mode, setMode] = useState<Mode | null>(null);
  /** The task the chat is asking a reward for. */
  const [pending, setPending] = useState<Task | null>(null);
  /** The repository the chat is waiting to hear an issue for. */
  const [writing, setWriting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<"board" | "office">("board");
  const [acting, setActing] = useState<string | null>(null);
  const nextId = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const told = useRef(new Map<string, string>());

  const tell = (from: Message["from"], body: ReactNode) => setMessages((m) => [...m, { id: nextId.current++, from, body }]);
  const fail = (err: unknown) => tell("bot", <span className="text-dot-red">{err instanceof Error ? err.message : "Something went wrong."}</span>);

  useEffect(() => {
    tell("bot", "Paste a link to your GitHub repository and tell me what needs doing, or paste a link to an issue that already exists. I'll put a USDC reward on it, collect proposals from contributors, and you pay only when you merge the work.");
    fetch("/studio/mode")
      .then((r) => r.json())
      .then(setMode)
      .catch(() => {});
    const poll = () =>
      fetch("/studio/tasks")
        .then((r) => (r.ok ? r.json() : []))
        .then(setTasks)
        .catch(() => {});
    void poll();
    const timer = setInterval(poll, 1200);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  // The chat narrates each task once per state, so you can follow along without watching the board.
  useEffect(() => {
    for (const t of tasks) {
      const mark = `${t.state}:${t.proposals.length}`;
      const before = told.current.get(id(t));
      if (before === mark) continue;
      told.current.set(id(t), mark);
      if (before === undefined && t.state !== "proposing") continue;
      if (t.state === "proposed") {
        setOpen(id(t));
        tell("bot", `${t.proposals.length} proposals are in for #${t.issue}. Read them on the right and assign the one you like.`);
      } else if (t.state === "review" && t.pull) {
        setOpen(id(t));
        tell("bot", `${t.assignee} opened pull request #${t.pull.number} for #${t.issue}. Review it, then merge. The merge releases the reward.`);
      } else if (t.state === "paid") {
        tell("bot", `#${t.issue} is merged and paid: ${t.reward} USDC went from escrow to ${t.assignee}. Paste another issue any time.`);
      } else if (t.state === "failed") {
        tell("bot", <span className="text-dot-red">#{t.issue} stopped: {t.error}</span>);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks]);

  const takeLink = async (text: string) => {
    tell("you", text);
    setBusy(true);
    try {
      const task = await post<Task & { needsText?: boolean; resumed?: boolean }>("/studio/issue", writing ? { repo: writing, text } : { link: text });
      if (task.needsText) {
        setWriting(task.repo);
        tell("bot", `${task.repo}, got it. What needs doing? Write it the way you'd write the issue: the first line becomes the title, anything after it the description.`);
        return;
      }
      setWriting(null);
      if (task.state !== "new") {
        setOpen(id(task));
        tell("bot", task.resumed ? `#${task.issue} already has ${task.reward} USDC in escrow from an earlier session. Picking it up from there: asking contributors for proposals.` : `#${task.issue} is already on the board.`);
      } else {
        setPending(task);
        tell(
          "bot",
          <>
            {writing ? "Opened" : "Found"} issue #{task.issue} in {task.repo}: <b>{task.title}</b>. How much USDC do you want to put on it?
          </>,
        );
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const fund = async (amount: string) => {
    if (!pending) return;
    const task = pending;
    tell("you", `${amount} USDC`);
    setBusy(true);
    try {
      const r = await post<{ quoteStatus: number; reward: string }>("/studio/fund", { repo: task.repo, issue: task.issue, amount });
      setPending(null);
      setOpen(id(task));
      tell(
        "bot",
        <>
          Done, with one paid call:
          <span className="mt-1.5 block font-mono text-xs text-muted">
            POST /fund → {r.quoteStatus} Payment Required → signed → {r.reward} USDC in escrow
          </span>
          <span className="mt-1.5 block">The task is now on the open feed where contributors look for work. Proposals will arrive on the right.</span>
        </>,
      );
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const act = async (label: string, path: string, body: object) => {
    setActing(label);
    try {
      await post(path, body);
    } catch (err) {
      fail(err);
    } finally {
      setActing(null);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    if (pending) void fund(text.replace(/\s*usdc$/i, ""));
    else void takeLink(text);
  };

  return (
    <div className="flex h-full">
      <aside aria-label="Chat" className="flex w-[400px] shrink-0 flex-col border-r border-line bg-col-gray">
        <header className="border-b border-line px-5 py-4">
          <h1 className="text-base font-semibold">Journeyman studio</h1>
          <p className="mt-0.5 text-xs text-muted">Put USDC on an issue. Pick a proposal. Pay on merge.</p>
        </header>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-auto px-4 py-4" aria-live="polite">
          {messages.map((m) => (
            <div key={m.id} className={m.from === "you" ? "flex justify-end" : "flex"}>
              <div className={`min-w-0 max-w-[92%] break-words rounded-lg px-3 py-2 leading-snug ${m.from === "you" ? "bg-ink text-white" : "card"}`}>{m.body}</div>
            </div>
          ))}
          {busy && <p className="px-1 text-xs text-muted">Working…</p>}
          {pending && !busy && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {["0.01", "0.05", "0.10"].map((a) => (
                <button key={a} onClick={() => void fund(a)} className="rounded-full border border-line bg-white px-3 py-1 text-xs hover:bg-hover">
                  {a} USDC
                </button>
              ))}
            </div>
          )}
          <div ref={end} />
        </div>

        <form onSubmit={submit} className="border-t border-line p-3">
          <label className="sr-only" htmlFor="studio-input">
            {pending ? "Reward in USDC" : writing ? "What needs doing" : "GitHub repository or issue link"}
          </label>
          <textarea
            id="studio-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) submit(e);
            }}
            disabled={busy}
            rows={writing && !pending ? 4 : 1}
            placeholder={pending ? "Reward in USDC, for example 0.05" : writing ? "Title on the first line, details below (Shift+Enter for a new line)" : "https://github.com/owner/name"}
            className="w-full resize-none rounded-md border border-line bg-white px-3 py-2 placeholder:text-faint disabled:bg-hover"
          />
        </form>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-line px-12 py-2.5">
          {mode && (
            <span className={`rounded px-2 py-0.5 text-xs ${mode.live ? "bg-tag-green" : "bg-tag-yellow"}`}>
              {mode.live ? "Live: posting to GitHub, paying on Arc testnet" : "Local demo: GitHub is a stand-in, nothing is posted"}
            </span>
          )}
          <div role="tablist" aria-label="View" className="ml-auto flex rounded-md bg-hover p-0.5 text-xs">
            {(["board", "office"] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded px-3 py-1 font-medium ${view === v ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}>
                {v === "board" ? "Board" : "Office"}
              </button>
            ))}
          </div>
        </div>

        {view === "office" ? (
          <div className="relative min-h-0 flex-1">
            <Office bounties={bounties} events={events} info={info} error={error} embedded />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <Board tasks={tasks} bounties={bounties} info={info} error={error} open={open} setOpen={setOpen} acting={acting} act={act} live={mode?.live ?? false} />
          </div>
        )}
      </main>
    </div>
  );
}

function Board(p: { live: boolean; tasks: Task[]; bounties: Bounty[]; info: Info; error: string | null; open: string | null; setOpen: (k: string | null) => void; acting: string | null; act: (label: string, path: string, body: object) => Promise<void> }) {
  const network = p.info.network === "eip155:5042002" ? "Arc testnet" : p.info.network === "eip155:31337" ? "Local chain" : (p.info.network ?? "…");
  const sum = (states: Task["state"][]) => p.tasks.filter((t) => states.includes(t.state)).reduce((n, t) => n + Number(t.reward ?? 0), 0);
  const usdc = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });

  if (p.tasks.length === 0)
    return (
      <div className="flex h-full items-center justify-center px-12">
        <div className="max-w-md text-center">
          <h2 className="text-2xl font-bold tracking-[-0.01em]">Your tasks will appear here</h2>
          <p className="mt-2 text-muted">Tell the chat which repository and what needs doing. The issue gets a USDC reward locked in escrow, contributors send proposals, you assign one, and the reward is released when you merge their pull request.</p>
        </div>
      </div>
    );

  return (
    <div className="px-12 pb-10 pt-8">
      <h2 className="text-[32px] font-bold leading-tight tracking-[-0.01em]">Tasks</h2>
      <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-2">
        <Stat label="Tasks" value={String(p.tasks.length)} />
        <Stat label="In escrow" value={`${usdc(sum(["proposing", "proposed", "working", "review"]))} USDC`} />
        <Stat label="Paid out" value={`${usdc(sum(["paid"]))} USDC`} />
        <Stat label="Network" value={network} />
      </dl>
      {p.error && (
        <p role="alert" className="mt-3 rounded bg-tag-red px-3 py-2">
          Can't reach the server ({p.error}).
        </p>
      )}

      <table className="mt-8 w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            <th className="w-16 py-1.5 font-normal">Issue</th>
            <th className="py-1.5 font-normal">Task</th>
            <th className="w-28 py-1.5 text-right font-normal">Reward</th>
            <th className="w-44 py-1.5 pl-4 font-normal">Status</th>
            <th className="w-24 py-1.5 font-normal">Assignee</th>
          </tr>
        </thead>
        <tbody>
          {p.tasks.map((t) => {
            const k = id(t);
            const s = STATES[t.state];
            const b = p.bounties.find((x) => x.repo === t.repo && x.issue === t.issue);
            return (
              <Fragment key={k}>
                <tr className="border-b border-line hover:bg-hover">
                  <td className="py-2 tabular-nums text-faint">#{t.issue}</td>
                  <td className="py-2 pr-3 font-medium">
                    <button onClick={() => p.setOpen(p.open === k ? null : k)} aria-expanded={p.open === k} className="text-left hover:underline">
                      {t.title}
                    </button>
                    <span className="ml-2 text-xs font-normal text-faint">{t.repo}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{t.reward ? `${t.reward} USDC` : ""}</td>
                  <td className="py-2 pl-4">
                    <span className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-1.5 pr-2 text-xs font-medium ${TAG[s.tone]}`}>
                      <span className={`h-2 w-2 rounded-full ${DOT[s.tone]}`} />
                      {s.label}
                    </span>
                  </td>
                  <td className="py-2 text-muted">{t.assignee ?? ""}</td>
                </tr>
                {p.open === k && (
                  <tr className="border-b border-line bg-col-gray">
                    <td />
                    <td colSpan={4} className="py-4 pr-6">
                      <Detail task={t} bounty={b} info={p.info} acting={p.acting} act={p.act} live={p.live} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Detail({ task: t, bounty: b, info, acting, act, live }: { live: boolean; task: Task; bounty?: Bounty; info: Info; acting: string | null; act: (label: string, path: string, body: object) => Promise<void> }) {
  const ref = { repo: t.repo, issue: t.issue };
  return (
    <div className="space-y-4 text-[13px]">
      <p className="text-muted">
        <a href={t.url} target="_blank" rel="noreferrer" className="underline">
          Open the issue on GitHub
        </a>
        {b?.fundTx && (
          <>
            {" · "}
            <Tx info={info} hash={b.fundTx} label="escrow transaction" />
          </>
        )}
        {b?.payoutTx && (
          <>
            {" · "}
            <Tx info={info} hash={b.payoutTx} label="payout transaction" />
          </>
        )}
      </p>

      {t.state === "proposing" && t.proposals.length === 0 && <p className="text-muted">Contributors are reading the issue. Proposals will show up here.</p>}

      {t.proposals.length > 0 && (
        <section aria-label="Proposals">
          <h4 className="mb-2 text-xs font-medium text-muted">Proposals</h4>
          <div className="grid gap-2 xl:grid-cols-3">
            {t.proposals.map((pr) => {
              const chosen = t.assignee === pr.by;
              return (
                <article key={pr.by} className={`card flex flex-col px-3 py-2.5 ${chosen ? "outline outline-2 outline-[#2383e2]" : ""} ${t.assignee && !chosen ? "opacity-60" : ""}`}>
                  <header className="flex items-baseline gap-2">
                    <b>{pr.by}</b>
                    <span className="text-xs text-muted">{pr.style}</span>
                    {pr.url && (
                      <a href={pr.url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-muted underline">
                        comment
                      </a>
                    )}
                  </header>
                  <div className="mt-1.5 flex-1 leading-snug">
                    <Markdown text={pr.text} />
                  </div>
                  {!t.assignee && t.state !== "failed" && (
                    <button onClick={() => void act(`assign-${pr.by}`, "/studio/assign", { ...ref, contributor: pr.by })} disabled={acting !== null} className="mt-2.5 self-start rounded-md bg-[#2383e2] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1b6fc4] disabled:opacity-60">
                      {acting === `assign-${pr.by}` ? "Assigning…" : `Assign to ${pr.by}`}
                    </button>
                  )}
                  {chosen && <p className="mt-2 text-xs font-medium text-[#2383e2]">Assigned</p>}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {t.state === "working" && <p className="text-muted">{t.assignee} is working on it. The pull request will appear here.</p>}

      {t.pull && (
        <section aria-label="Pull request" className="card px-3 py-2.5">
          <header className="flex items-center gap-3">
            <b>Pull request #{t.pull.number}</b>
            <span className="text-xs text-muted">by {t.assignee}</span>
            {live && (
              <a href={t.pull.url} target="_blank" rel="noreferrer" className="text-xs text-muted underline">
                review on GitHub
              </a>
            )}
            {t.state === "review" && (
              <button onClick={() => void act("merge", "/studio/merge", ref)} disabled={acting !== null} className="ml-auto rounded-md bg-[#2383e2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1b6fc4] disabled:opacity-60">
                {acting === "merge" ? "Merging…" : `Merge and pay ${t.reward} USDC`}
              </button>
            )}
            {t.state === "paid" && <span className="ml-auto text-xs font-medium text-dot-green">Merged. {t.reward} USDC released from escrow.</span>}
          </header>
          {t.pull.summary && <p className="mt-1.5 leading-snug text-muted">{t.pull.summary}</p>}
        </section>
      )}

      {t.state === "failed" && (
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 text-dot-red">{t.error}</p>
          <button onClick={() => void act("retry", "/studio/retry", ref)} disabled={acting !== null} className="shrink-0 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium hover:bg-hover disabled:opacity-60">
            {acting === "retry" ? "Retrying…" : "Try again"}
          </button>
        </div>
      )}
    </div>
  );
}

function Tx({ info, hash, label }: { info: Info; hash: string; label: string }) {
  const url = info.explorerUrl?.startsWith("https://") ? txUrl(info, hash) : undefined;
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="underline">
      {label}
    </a>
  ) : (
    <span>
      {label} <span className="font-mono text-xs">{hash.slice(0, 12)}…</span>
    </span>
  );
}

/** Enough Markdown for a short proposal: paragraphs and bold. Everything else is shown as written. */
function Markdown({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n+/).map((line, i) => (
        <p key={i} className={i ? "mt-1" : ""}>
          {line.split(/(\*\*[^*]+\*\*)/).map((part, j) => (part.startsWith("**") && part.endsWith("**") ? <b key={j}>{part.slice(2, -2)}</b> : <span key={j}>{part}</span>))}
        </p>
      ))}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
