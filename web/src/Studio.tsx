import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DOT, TAG, type Tone } from "./App";
import { txUrl, type Bounty, type Info, type LedgerEvent } from "./api";
import { Office } from "./Office";
import { bodyColor } from "./office/layout";
import { lookFor, robot } from "./office/sprites";

interface Proposal {
  by: string;
  style: string;
  text: string;
  url?: string;
}
interface Step {
  at: number;
  kind: "issue" | "funded" | "proposal" | "assigned" | "pull" | "paid" | "stopped";
  text: string;
  url?: string;
}
interface Task {
  repo: string;
  issue: number;
  title: string;
  body: string;
  url: string;
  state: "new" | "funded" | "proposing" | "proposed" | "working" | "review" | "merging" | "paid" | "failed";
  step?: string;
  reward?: string;
  proposals: Proposal[];
  assignee?: string;
  pull?: { number: number; url: string; summary?: string; files?: { path: string; additions: number; deletions: number; patch?: string }[] };
  error?: string;
  busy?: string[];
  since?: number;
  history: Step[];
}
interface Message {
  id: number;
  at: number;
  from: "bot" | "you";
  text: string;
  mono?: string;
  tone?: "error";
}
/** Everything the page shows comes from the server, so a refresh loses nothing. */
interface State {
  live: boolean;
  contributors: { name: string; style: string }[];
  wallet: { address: string; label: string; usdc: string; escrow: string; faucet: string | null; explorer: string | null };
  chat: { messages: Message[]; stage: "link" | "text" | "amount" };
  tasks: Task[];
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${path} answered ${res.status}`);
  return data;
}
const id = (t: Pick<Task, "repo" | "issue">) => `${t.repo}#${t.issue}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const STATES: Record<Task["state"], { label: string; tone: Tone }> = {
  new: { label: "Not funded", tone: "gray" },
  funded: { label: "Funded", tone: "yellow" },
  proposing: { label: "Collecting proposals", tone: "yellow" },
  proposed: { label: "Pick a proposal", tone: "blue" },
  working: { label: "In progress", tone: "blue" },
  review: { label: "Ready to merge", tone: "blue" },
  merging: { label: "Merging and paying", tone: "blue" },
  paid: { label: "Paid", tone: "green" },
  failed: { label: "Stopped", tone: "red" },
};

/** Chat on the left to put an issue up for work; the board on the right to run it. */
export function Studio({ bounties, events, info, error }: { bounties: Bounty[]; events: LedgerEvent[]; info: Info; error: string | null }) {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<"board" | "office">("board");
  const [acting, setActing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [showWallet, setShowWallet] = useState(false);
  const [now, setNow] = useState(Date.now());
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef(new Map<string, string>());

  const refresh = () =>
    fetch("/studio/state")
      .then((r) => r.json())
      .then(setState)
      .catch(() => {});
  useEffect(() => {
    void refresh();
    const poll = setInterval(refresh, 1000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  const messages = state?.chat.messages ?? [];
  const tasks = state?.tasks ?? [];
  const stage = state?.chat.stage ?? "link";
  const lastMessage = messages.at(-1)?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lastMessage, busy]);

  // Open the task that just needs you: proposals to read, or a pull request to merge.
  useEffect(() => {
    for (const t of tasks) {
      const before = seen.current.get(id(t));
      seen.current.set(id(t), t.state);
      if (before !== t.state && (t.state === "proposing" || t.state === "proposed" || t.state === "review")) setOpen(id(t));
    }
  }, [tasks]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    setDraft("");
    setBusy(true);
    try {
      await post("/studio/chat", { text });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  const act = async (label: string, path: string, body: object) => {
    setActing(label);
    setProblem(null);
    try {
      await post(path, body);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      await refresh();
      setActing(null);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft);
  };

  return (
    <div className="flex h-full">
      <aside aria-label="Chat" className="flex w-[clamp(300px,34vw,400px)] shrink-0 flex-col border-r border-line bg-col-gray">
        <header className="border-b border-line px-5 py-4">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h1 className="text-base font-semibold">Journeyman studio</h1>
              <p className="mt-0.5 text-xs text-muted">Put USDC on an issue. Pick a proposal. Pay on merge.</p>
            </div>
            {state && (
              <button onClick={() => setShowWallet((v) => !v)} aria-expanded={showWallet} className="shrink-0 rounded-md border border-line bg-white px-2.5 py-1 text-right text-xs hover:bg-hover">
                <span className="block text-muted">Sponsor wallet</span>
                <span className="block font-semibold tabular-nums">{state.wallet.usdc} USDC</span>
              </button>
            )}
          </div>
          {state && showWallet && (
            <div className="card mt-3 space-y-1.5 px-3 py-2.5 text-xs">
              <p className="font-medium">{state.wallet.label}</p>
              <p className="text-muted">This wallet pays for the tasks you fund. It signs each x402 payment; it never sends a transaction itself, so it needs USDC but no gas.</p>
              <p className="break-all font-mono">{state.wallet.address}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <button onClick={() => void navigator.clipboard?.writeText(state.wallet.address)} className="underline">
                  Copy address
                </button>
                {state.wallet.faucet && (
                  <a href={state.wallet.faucet} target="_blank" rel="noreferrer" className="underline">
                    Get testnet USDC
                  </a>
                )}
                {state.wallet.explorer && (
                  <a href={state.wallet.explorer} target="_blank" rel="noreferrer" className="underline">
                    View on explorer
                  </a>
                )}
              </div>
              <p className="text-muted">To top it up, send USDC to this address{state.live ? " on Arc testnet" : " (on the local chain it starts with 1000 test USDC)"}. Held in escrow right now: {state.wallet.escrow} USDC.</p>
            </div>
          )}
        </header>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-auto px-4 py-4" aria-live="polite">
          {messages.map((m) => (
            <div key={m.id} className={m.from === "you" ? "flex justify-end" : "flex"}>
              <div className={`min-w-0 max-w-[92%] break-words rounded-lg px-3 py-2 leading-snug ${m.from === "you" ? "whitespace-pre-wrap bg-ink text-white" : "card"} ${m.tone === "error" ? "text-dot-red" : ""}`}>
                {m.from === "you" ? m.text : <Markdown text={m.text} />}
                {m.mono && <span className="mt-1.5 block font-mono text-xs text-muted">{m.mono}</span>}
              </div>
            </div>
          ))}
          {busy && <Dots label="Working" />}
          {stage !== "link" && !busy && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {stage === "amount" &&
                ["0.01", "0.05", "0.10"].map((a) => (
                  <button key={a} onClick={() => void send(a)} className="rounded-full border border-line bg-white px-3 py-1 text-xs hover:bg-hover">
                    {a} USDC
                  </button>
                ))}
              <button onClick={() => void act("cancel", "/studio/chat/cancel", {})} className="px-2 py-1 text-xs text-muted hover:text-ink">
                Cancel
              </button>
            </div>
          )}
          <div ref={end} />
        </div>

        <form onSubmit={submit} className="border-t border-line p-3">
          <label className="sr-only" htmlFor="studio-input">
            {stage === "amount" ? "Reward in USDC" : stage === "text" ? "What needs doing" : "GitHub repository or issue link"}
          </label>
          <textarea
            id="studio-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) submit(e);
            }}
            disabled={busy}
            rows={stage === "text" ? 4 : 1}
            placeholder={stage === "amount" ? "Reward in USDC, for example 0.05" : stage === "text" ? "Title on the first line, details below (Shift+Enter for a new line)" : "https://github.com/owner/name"}
            className="w-full resize-none rounded-md border border-line bg-white px-3 py-2 placeholder:text-faint disabled:bg-hover"
          />
          {messages.length > 1 && (
            <button type="button" onClick={() => void act("reset", "/studio/chat/reset", {})} className="mt-1.5 text-xs text-faint hover:text-ink">
              Clear the conversation (tasks stay on the board)
            </button>
          )}
        </form>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-line px-6 py-2.5 lg:px-12">
          {state && <span className={`min-w-0 truncate rounded px-2 py-0.5 text-xs ${state.live ? "bg-tag-green" : "bg-tag-yellow"}`}>{state.live ? "Live: posting to GitHub, paying on Arc testnet" : "Local demo: GitHub is a stand-in, nothing is posted"}</span>}
          <a href="/api/tasks" target="_blank" rel="noreferrer" className="ml-auto shrink-0 text-xs text-muted underline" title="The feed agents poll to find funded tasks">
            Open feed
          </a>
          <div role="tablist" aria-label="View" className="flex shrink-0 rounded-md bg-hover p-0.5 text-xs">
            {(["board", "office"] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded px-3 py-1 font-medium ${view === v ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}>
                {v === "board" ? "Board" : "Office"}
              </button>
            ))}
          </div>
        </div>
        {problem && (
          <p role="alert" className="flex items-center gap-3 bg-tag-red px-6 py-2 text-[13px] lg:px-12">
            <span className="min-w-0 flex-1">{problem}</span>
            <button onClick={() => setProblem(null)} className="underline">
              Dismiss
            </button>
          </p>
        )}

        {view === "office" ? (
          <div className="relative min-h-0 flex-1">
            <Office bounties={bounties} events={events} info={info} error={error} embedded />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <Board tasks={tasks} bounties={bounties} info={info} error={error} open={open} setOpen={setOpen} acting={acting} act={act} live={state?.live ?? false} contributors={state?.contributors ?? []} now={now} />
          </div>
        )}
      </main>
    </div>
  );
}

type Shared = { info: Info; acting: string | null; act: (label: string, path: string, body: object) => Promise<void>; live: boolean; contributors: State["contributors"]; now: number };

function Board(p: Shared & { tasks: Task[]; bounties: Bounty[]; error: string | null; open: string | null; setOpen: (k: string | null) => void }) {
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
    <div className="px-6 pb-10 pt-8 lg:px-12">
      <h2 className="text-[32px] font-bold leading-tight tracking-[-0.01em]">Tasks</h2>
      <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-2">
        <Stat label="Tasks" value={String(p.tasks.length)} />
        <Stat label="In escrow" value={`${usdc(sum(["proposing", "proposed", "working", "review", "merging", "failed"]))} USDC`} />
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
            <th className="w-24 py-1.5 text-right font-normal">Reward</th>
            <th className="w-44 py-1.5 pl-4 font-normal">Status</th>
            <th className="w-24 py-1.5 font-normal">Assignee</th>
          </tr>
        </thead>
        <tbody>
          {p.tasks.map((t) => {
            const k = id(t);
            const s = STATES[t.state];
            const waiting = (t.state === "proposing" || t.state === "working") && t.since ? ` · ${clock(p.now - t.since)}` : "";
            return (
              <Fragment key={k}>
                <tr className="border-b border-line hover:bg-hover">
                  <td className="py-2 tabular-nums text-faint">#{t.issue}</td>
                  <td className="py-2 pr-3 font-medium">
                    <button onClick={() => p.setOpen(p.open === k ? null : k)} aria-expanded={p.open === k} className="text-left hover:underline">
                      {t.title}
                    </button>
                    <span className="ml-2 hidden text-xs font-normal text-faint lg:inline">{t.repo}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{t.reward ? `${t.reward} USDC` : ""}</td>
                  <td className="py-2 pl-4">
                    <span className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-1.5 pr-2 text-xs font-medium tabular-nums transition-colors duration-500 ${TAG[s.tone]}`}>
                      <span className={`h-2 w-2 rounded-full ${DOT[s.tone]} ${waiting ? "animate-pulse" : ""}`} />
                      {s.label}
                      {waiting}
                    </span>
                  </td>
                  <td className="py-2 text-muted">
                    {t.assignee && (
                      <span className="inline-flex items-center gap-1.5">
                        <Avatar name={t.assignee} size={18} />
                        {t.assignee}
                      </span>
                    )}
                  </td>
                </tr>
                {p.open === k && (
                  <tr className="border-b border-line bg-col-gray">
                    <td />
                    <td colSpan={4} className="py-4 pr-6">
                      <Detail task={t} bounty={p.bounties.find((x) => x.repo === t.repo && x.issue === t.issue)} {...p} />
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

function Detail({ task: t, bounty: b, info, acting, act, live, contributors, now }: Shared & { task: Task; bounty?: Bounty }) {
  const ref = { repo: t.repo, issue: t.issue };
  const waitingOn = t.state === "proposing" ? (t.busy ?? []) : [];
  return (
    <div className="grid gap-6 text-[13px] 2xl:grid-cols-[1fr_220px]">
      <div className="min-w-0 space-y-4">
        {(t.proposals.length > 0 || waitingOn.length > 0) && (
          <section aria-label="Proposals">
            <h4 className="mb-2 text-xs font-medium text-muted">Proposals</h4>
            <div className="grid gap-2 lg:grid-cols-3">
              {t.proposals.map((pr) => {
                const chosen = t.assignee === pr.by;
                return (
                  <article key={pr.by} className={`card arrive flex flex-col px-3 py-2.5 ${chosen ? "outline outline-2 outline-[#2383e2]" : ""} ${t.assignee && !chosen ? "opacity-60" : ""}`}>
                    <header className="flex items-center gap-2">
                      <Avatar name={pr.by} />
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
              {waitingOn.map((name) => (
                <article key={name} className="rounded-md border border-dashed border-line px-3 py-2.5">
                  <header className="flex items-center gap-2">
                    <Avatar name={name} />
                    <b>{name}</b>
                    <span className="text-xs text-muted">{contributors.find((c) => c.name === name)?.style}</span>
                  </header>
                  <div className="mt-2">
                    <Dots label={live ? "Reading the repository" : "Writing a proposal"} />
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {t.state === "working" && (
          <div className="rounded-md border border-dashed border-line px-3 py-2.5">
            <Dots label={`${t.assignee} is making the change${t.since ? ` · ${clock(now - t.since)}` : ""}`} />
          </div>
        )}

        {t.pull && (
          <section aria-label="Pull request" className="card arrive px-3 py-2.5">
            <header className="flex flex-wrap items-center gap-3">
              {t.assignee && <Avatar name={t.assignee} />}
              <b>Pull request #{t.pull.number}</b>
              <span className="text-xs text-muted">by {t.assignee}</span>
              {live && (
                <a href={t.pull.url} target="_blank" rel="noreferrer" className="text-xs text-muted underline">
                  review on GitHub
                </a>
              )}
              {t.state === "review" && (
                <button onClick={() => void act("merge", "/studio/merge", ref)} disabled={acting !== null} className="ml-auto rounded-md bg-[#2383e2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1b6fc4] disabled:opacity-60">
                  {acting === "merge" ? "Merging and releasing the reward…" : `Merge and pay ${t.reward} USDC`}
                </button>
              )}
              {t.state === "merging" && (
                <span className="ml-auto">
                  <Dots label={t.step ?? "Merging"} />
                </span>
              )}
              {t.state === "paid" && <span className="ml-auto text-xs font-medium text-dot-green">Merged. {t.reward} USDC released from escrow.</span>}
            </header>
            {t.pull.summary && (
              <div className="mt-1.5 leading-snug text-muted">
                <Markdown text={t.pull.summary} />
              </div>
            )}
            {t.pull.files && t.pull.files.length > 0 && <Diff files={t.pull.files} />}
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

      <aside aria-label="Timeline">
        <h4 className="mb-2 text-xs font-medium text-muted">Timeline</h4>
        <ol className="space-y-2 border-l border-line pl-3">
          {t.history.map((h, i) => (
            <li key={i} className="relative">
              <span className={`absolute -left-[17px] top-1.5 h-2 w-2 rounded-full ${h.kind === "paid" ? "bg-dot-green" : h.kind === "stopped" ? "bg-dot-red" : "bg-dot-gray"}`} />
              <p className="leading-snug">
                {h.url ? (
                  <a href={h.url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:decoration-ink">
                    {h.text}
                  </a>
                ) : (
                  h.text
                )}
              </p>
              <p className="text-xs text-faint">{new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</p>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">
          <a href={t.url} target="_blank" rel="noreferrer" className="underline">
            Open the issue
          </a>
          {b?.fundTx && !live && <span> · escrow tx {b.fundTx.slice(0, 10)}…</span>}
          {b?.payoutTx && !live && <span> · payout tx {b.payoutTx.slice(0, 10)}…</span>}
          {b?.fundTx && live && txUrl(info, b.fundTx) === undefined && <span> · {b.fundTx.slice(0, 10)}…</span>}
        </p>
      </aside>
    </div>
  );
}

/** A contributor's face: the same pixel robot that walks around the office. */
const faces = new Map<string, string>();
function Avatar({ name, size = 22 }: { name: string; size?: number }) {
  let src = faces.get(name);
  if (!src) {
    src = robot(lookFor(name, bodyColor(name)), "stand").canvas.toDataURL();
    faces.set(name, src);
  }
  return <img src={src} alt="" width={size} height={size} className="shrink-0 rounded bg-hover object-contain p-px" style={{ imageRendering: "pixelated", width: size, height: size }} />;
}

/** The pull request's changes, so the review happens where the merge button is. */
function Diff({ files }: { files: NonNullable<NonNullable<Task["pull"]>["files"]> }) {
  const [shut, setShut] = useState<Record<string, boolean>>({});
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs font-medium text-muted">
        {files.length} file{files.length === 1 ? "" : "s"} changed
      </p>
      {files.map((f) => (
        <div key={f.path} className="overflow-hidden rounded-md border border-line bg-white">
          <button onClick={() => setShut((s) => ({ ...s, [f.path]: !s[f.path] }))} aria-expanded={!shut[f.path]} className="flex w-full items-center gap-2 bg-col-gray px-2.5 py-1.5 text-left font-mono text-xs hover:bg-hover">
            <span className="min-w-0 flex-1 truncate">{f.path}</span>
            <span className="text-dot-green">+{f.additions}</span>
            <span className="text-dot-red">−{f.deletions}</span>
          </button>
          {!shut[f.path] &&
            (f.patch ? (
              <pre className="max-h-80 overflow-auto font-mono text-[12px] leading-[1.45]">
                {f.patch.split("\n").map((line, i) => (
                  <div key={i} className={`whitespace-pre px-2.5 ${line.startsWith("@@") ? "bg-col-blue text-muted" : line.startsWith("+") ? "bg-col-green" : line.startsWith("-") ? "bg-col-red" : ""}`}>
                    {line || " "}
                  </div>
                ))}
              </pre>
            ) : (
              <p className="px-2.5 py-2 text-xs text-muted">No text diff for this file. Open the pull request to see it.</p>
            ))}
        </div>
      ))}
    </div>
  );
}

function Dots({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 px-1 text-xs text-muted">
      <span className="flex gap-0.5" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-dot-gray" style={{ animationDelay: `${i * 150}ms` }} />
        ))}
      </span>
      {label}
    </p>
  );
}

/** Enough Markdown for chat lines and short proposals: paragraphs, bold, inline code and fenced code. */
function Markdown({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, j) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <b key={j}>{part.slice(2, -2)}</b>
      ) : part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
        <code key={j} className="rounded bg-hover px-1 py-px font-mono text-[12px]">
          {part.slice(1, -1)}
        </code>
      ) : (
        <span key={j}>{part}</span>
      ),
    );
  return (
    <>
      {text.split(/```[\w-]*\n?/).map((block, i) =>
        i % 2 === 1 ? (
          <pre key={i} className="my-1.5 overflow-x-auto rounded bg-hover px-2 py-1.5 font-mono text-[12px] leading-snug">
            {block.trim()}
          </pre>
        ) : (
          block
            .split(/\n+/)
            .filter((line) => line.trim())
            .map((line, j) => (
              <p key={`${i}-${j}`} className={i + j ? "mt-1" : ""}>
                {inline(line)}
              </p>
            ))
        ),
      )}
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
