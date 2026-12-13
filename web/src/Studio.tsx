import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DOT, TAG, type Tone } from "./App";
import { txUrl, type Bounty, type Info, type LedgerEvent } from "./api";
import { Office } from "./Office";

interface PlannedTask {
  title: string;
  kind: string;
  goal: string;
  doneWhen: string;
  scope: string[];
  size: string;
  reward: string;
}
interface Plan {
  repo: string;
  source: "example" | "model" | "outline";
  note?: string;
  total: string;
  milestones: { name: string; tasks: PlannedTask[] }[];
}
interface Example {
  id: string;
  name: string;
  repo: string;
  brief: string;
}
interface Message {
  id: number;
  from: "bot" | "you";
  body: ReactNode;
}
type Stage = "repo" | "brief" | "planning" | "plan" | "posting" | "funded" | "working" | "done";

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${path} answered ${res.status}`);
  return data;
}
const usdc = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chat on the left to set a project up; its board on the right to watch it run. */
export function Studio({ bounties, events, info, error }: { bounties: Bounty[]; events: LedgerEvent[]; info: Info; error: string | null }) {
  const [stage, setStage] = useState<Stage>("repo");
  const [messages, setMessages] = useState<Message[]>([]);
  const [examples, setExamples] = useState<Example[]>([]);
  const [repo, setRepo] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  /** issue number → where the task sits in the plan */
  const [placed, setPlaced] = useState<Record<number, { milestone: string; kind: string }>>({});
  const [draft, setDraft] = useState("");
  const [merging, setMerging] = useState<number | null>(null);
  const [view, setView] = useState<"board" | "office">("board");
  const nextId = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const brief = useRef("");

  const tell = (from: Message["from"], body: ReactNode) => setMessages((m) => [...m, { id: nextId.current++, from, body }]);

  useEffect(() => {
    tell("bot", "What are we building? Paste the GitHub repository you want work done in, or start from an example.");
    fetch("/studio/examples")
      .then((r) => (r.ok ? r.json() : []))
      .then(setExamples)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const mine = useMemo(() => bounties.filter((b) => b.repo === repo).sort((a, b) => a.issue - b.issue), [bounties, repo]);
  const paid = mine.filter((b) => b.status === "released");

  useEffect(() => {
    if (stage !== "working" || mine.length === 0 || paid.length !== mine.length) return;
    setStage("done");
    const total = paid.reduce((n, b) => n + Number(b.amount ?? 0), 0);
    const people = new Set(paid.map((b) => b.paidTo ?? b.worker)).size;
    tell("bot", `Every task is merged and paid: ${usdc(total)} USDC to ${people} contributors, released from escrow on each merge. Nothing was paid for work you didn't accept.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, mine.length, paid.length]);

  const fail = (err: unknown) => tell("bot", <span className="text-dot-red">{err instanceof Error ? err.message : "Something went wrong."}</span>);

  const takeRepo = async (text: string) => {
    tell("you", text);
    try {
      const { repo: name } = await post<{ repo: string }>("/studio/repo", { repo: text });
      setRepo(name);
      setStage("brief");
      tell("bot", `Got it: ${name}. Now describe what you want built. A PRD, a feature list or a paragraph all work.`);
    } catch (err) {
      fail(err);
    }
  };

  const takeBrief = async (text: string, example?: string, forRepo = repo) => {
    tell("you", text);
    brief.current = text;
    setStage("planning");
    try {
      const p = await post<Plan>("/studio/plan", { repo: forRepo, brief: text, example });
      setPlan(p);
      setStage("plan");
      const count = p.milestones.reduce((n, m) => n + m.tasks.length, 0);
      tell(
        "bot",
        <>
          Here's how I'd break it down: {p.milestones.length} milestones, {count} tasks, {p.total} USDC in total. Each task has one command that decides whether it's done, so a stranger can finish it without asking you anything. The plan is on the right.
          {p.note && <span className="mt-1.5 block text-xs text-muted">{p.note}</span>}
        </>,
      );
    } catch (err) {
      setStage("brief");
      fail(err);
    }
  };

  const startExample = async (e: Example) => {
    tell("you", e.repo);
    try {
      const { repo: name } = await post<{ repo: string }>("/studio/repo", { repo: e.repo });
      setRepo(name);
      await takeBrief(e.brief, e.id, name);
    } catch (err) {
      fail(err);
    }
  };

  const postAll = async () => {
    if (!plan) return;
    setStage("posting");
    tell("you", "Post them and fund them.");
    tell("bot", "Creating each task with a paid call. The server answers 402 with the price, your wallet signs a USDC authorization, and the reward is locked in escrow.");
    try {
      for (const m of plan.milestones) {
        for (const t of m.tasks) {
          const r = await post<{ issue: number; title: string; reward: string; quoteStatus: number; fundTx?: string }>("/studio/task", { repo, brief: brief.current, milestone: m.name, task: t });
          setPlaced((p) => ({ ...p, [r.issue]: { milestone: m.name, kind: t.kind } }));
          tell(
            "bot",
            <span className="flex items-baseline gap-2 text-[13px]">
              <span className="tabular-nums text-faint">#{r.issue}</span>
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="shrink-0 font-mono text-xs text-muted">{r.quoteStatus} → signed →</span>
              <span className="shrink-0 font-medium tabular-nums">{r.reward}</span>
            </span>,
          );
          await wait(250);
        }
      }
      setStage("funded");
      tell("bot", `All funded: ${plan.total} USDC is locked in escrow and the tasks are open. Anyone can claim one with a comment and get paid when you merge their pull request.`);
    } catch (err) {
      setStage("plan");
      fail(err);
    }
  };

  const bringAgents = async () => {
    setStage("working");
    tell("you", "Bring in the demo contributors.");
    try {
      const r = await post<{ contributors?: string[] }>("/studio/agents", { repo });
      tell("bot", `${r.contributors?.length ?? "A few"} scripted contributors are claiming tasks and opening pull requests. When one is in review, merge it on the right. The merge is what pays.`);
    } catch (err) {
      setStage("funded");
      fail(err);
    }
  };

  const merge = async (pull: number) => {
    setMerging(pull);
    try {
      await post("/studio/merge", { repo, pull });
    } catch (err) {
      fail(err);
    } finally {
      setMerging(null);
    }
  };

  const reset = () => {
    setStage("repo");
    setRepo("");
    setPlan(null);
    setPlaced({});
    tell("bot", "Fresh start. Which repository?");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    if (stage === "repo") void takeRepo(text);
    else if (stage === "brief") void takeBrief(text);
  };
  const typing = stage === "repo" || stage === "brief";

  return (
    <div className="flex h-full">
      <aside aria-label="Chat" className="flex w-[400px] shrink-0 flex-col border-r border-line bg-col-gray">
        <header className="border-b border-line px-5 py-4">
          <h1 className="text-base font-semibold">Journeyman studio</h1>
          <p className="mt-0.5 text-xs text-muted">Describe the work. Fund it in USDC. Pay on merge.</p>
        </header>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-auto px-4 py-4" aria-live="polite">
          {messages.map((m) => (
            <div key={m.id} className={m.from === "you" ? "flex justify-end" : "flex"}>
              <div className={`min-w-0 max-w-[92%] whitespace-pre-wrap rounded-lg px-3 py-2 leading-snug ${m.from === "you" ? "bg-ink text-white" : "card"}`}>{m.body}</div>
            </div>
          ))}
          {stage === "planning" && <p className="px-1 text-xs text-muted">Reading the brief and splitting it into tasks…</p>}

          {stage === "repo" && examples.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {examples.map((e) => (
                <button key={e.id} onClick={() => void startExample(e)} className="rounded-full border border-line bg-white px-3 py-1 text-xs hover:bg-hover">
                  {e.name}
                </button>
              ))}
            </div>
          )}
          {stage === "plan" && (
            <div className="flex gap-1.5 pt-1">
              <Action onClick={() => void postAll()}>Post and fund all</Action>
              <Quiet onClick={reset}>Start over</Quiet>
            </div>
          )}
          {stage === "funded" && (
            <div className="flex gap-1.5 pt-1">
              <Action onClick={() => void bringAgents()}>Bring in demo contributors</Action>
            </div>
          )}
          {stage === "done" && (
            <div className="flex gap-1.5 pt-1">
              <Quiet onClick={reset}>Start another project</Quiet>
            </div>
          )}
          <div ref={end} />
        </div>

        <form onSubmit={submit} className="border-t border-line p-3">
          <label className="sr-only" htmlFor="studio-input">
            {stage === "brief" ? "Describe what you want built" : "GitHub repository"}
          </label>
          <textarea
            id="studio-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) submit(e);
            }}
            disabled={!typing}
            rows={stage === "brief" ? 4 : 1}
            placeholder={stage === "repo" ? "https://github.com/owner/name" : stage === "brief" ? "What should this become?" : "Use the buttons above"}
            className="w-full resize-none rounded-md border border-line bg-white px-3 py-2 placeholder:text-faint disabled:bg-hover"
          />
        </form>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        {repo && (
          <div className="flex items-center gap-3 border-b border-line px-12 py-2.5">
            <span className="truncate text-muted">{repo}</span>
            <div role="tablist" aria-label="View" className="ml-auto flex rounded-md bg-hover p-0.5 text-xs">
              {(["board", "office"] as const).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded px-3 py-1 font-medium ${view === v ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}>
                  {v === "board" ? "Board" : "Office"}
                </button>
              ))}
            </div>
          </div>
        )}
        {repo && view === "office" ? (
          <div className="relative min-h-0 flex-1">
            <Office bounties={mine} events={events.filter((e) => !e.bountyId || mine.some((b) => b.bountyId === e.bountyId))} info={info} error={error} embedded />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <Dashboard repo={repo} plan={plan} placed={placed} bounties={mine} info={info} error={error} onMerge={merge} merging={merging} />
          </div>
        )}
      </main>
    </div>
  );
}

const Action = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button onClick={onClick} className="rounded-md bg-[#2383e2] px-3 py-1.5 font-medium text-white hover:bg-[#1b6fc4]">
    {children}
  </button>
);
const Quiet = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button onClick={onClick} className="rounded-md border border-line bg-white px-3 py-1.5 hover:bg-hover">
    {children}
  </button>
);

type Row = { key: string; issue?: number; title: string; kind: string; reward: string; state: string; tone: Tone; who?: string; pull?: number; tx?: string; task: PlannedTask; fundTx?: string; payoutTx?: string };

function stateOf(b: Bounty): { state: string; tone: Tone } {
  if (b.status === "released") return { state: "Paid", tone: "green" };
  if (b.status === "refunded") return { state: "Refunded", tone: "red" };
  if (b.status === "in_review") return { state: "In review", tone: "blue" };
  if (b.status === "funded") return b.claim ? { state: "Claimed", tone: "yellow" } : { state: "Open", tone: "yellow" };
  return { state: "Posted", tone: "gray" };
}

function Dashboard(p: { repo: string; plan: Plan | null; placed: Record<number, { milestone: string; kind: string }>; bounties: Bounty[]; info: Info; error: string | null; onMerge: (pull: number) => void; merging: number | null }) {
  const network = p.info.network === "eip155:5042002" ? "Arc testnet" : p.info.network === "eip155:31337" ? "Local chain" : (p.info.network ?? "…");
  const escrow = p.bounties.filter((b) => b.status === "funded" || b.status === "in_review").reduce((n, b) => n + Number(b.amount ?? 0), 0);
  const paidOut = p.bounties.filter((b) => b.status === "released").reduce((n, b) => n + Number(b.amount ?? 0), 0);

  if (!p.repo)
    return (
      <div className="flex h-full items-center justify-center px-12">
        <div className="max-w-md text-center">
          <h2 className="text-2xl font-bold tracking-[-0.01em]">Your project board will appear here</h2>
          <p className="mt-2 text-muted">Tell the chat which repository and what you want built. It turns the description into tasks, you fund them with USDC, and contributors are paid when you merge their work.</p>
        </div>
      </div>
    );

  const groups = (p.plan?.milestones ?? []).map((m) => {
    const live = p.bounties.filter((b) => p.placed[b.issue]?.milestone === m.name);
    const rows: Row[] = m.tasks.map((t, i) => {
      const b = live.find((x) => x.title === t.title) ?? live[i];
      if (!b) return { key: `${m.name}-${i}`, title: t.title, kind: t.kind, reward: t.reward, state: "Draft", tone: "gray", task: t };
      const pr = b.prs?.at(-1);
      return { key: b.bountyId, issue: b.issue, title: b.title, kind: t.kind, reward: b.amount ?? t.reward, ...stateOf(b), who: b.paidTo ?? pr?.author ?? b.claim?.by, pull: b.status === "in_review" ? (b.pr ?? pr?.number) : undefined, tx: txUrl(p.info, b.payoutTx ?? b.fundTx), task: t, fundTx: b.fundTx, payoutTx: b.payoutTx };
    });
    return { name: m.name, rows };
  });
  const count = groups.reduce((n, g) => n + g.rows.length, 0);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="px-12 pb-10 pt-10">
      <p className="text-xs text-muted">Project</p>
      <h2 className="text-[32px] font-bold leading-tight tracking-[-0.01em]">{p.repo}</h2>
      <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-2">
        <Stat label="Tasks" value={String(count)} />
        <Stat label="In escrow" value={`${usdc(escrow)} USDC`} />
        <Stat label="Paid out" value={`${usdc(paidOut)} USDC`} />
        <Stat label="Network" value={network} />
      </dl>
      <p className="mt-4 rounded bg-tag-yellow px-3 py-2 text-xs">Local demo. GitHub is a stand-in here, so nothing is posted to github.com. The server, the escrow contract and the x402 payments are the real code.</p>
      {p.error && (
        <p role="alert" className="mt-3 rounded bg-tag-red px-3 py-2">
          Can't reach the server ({p.error}).
        </p>
      )}

      {groups.length === 0 && <p className="mt-10 text-muted">Waiting for a description of what to build.</p>}
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name} className="mt-8">
          <div className="mb-1 flex items-center gap-3">
            <h3 className="font-semibold">{g.name}</h3>
            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-tag-gray" aria-hidden="true">
              <div className="h-full rounded-full bg-dot-green transition-[width] duration-500" style={{ width: `${(100 * g.rows.filter((r) => r.state === "Paid").length) / g.rows.length}%` }} />
            </div>
            <span className="text-xs text-muted">
              {g.rows.filter((r) => r.state === "Paid").length} of {g.rows.length} paid
            </span>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="w-12 py-1.5 font-normal">#</th>
                <th className="py-1.5 font-normal">Task</th>
                <th className="w-24 py-1.5 font-normal">Kind</th>
                <th className="w-28 py-1.5 text-right font-normal">Reward</th>
                <th className="w-28 py-1.5 pl-4 font-normal">Status</th>
                <th className="w-24 py-1.5 font-normal">Who</th>
                <th className="w-32 py-1.5 font-normal" />
              </tr>
            </thead>
            <tbody>
              {g.rows.flatMap((r) => [
                <tr key={r.key} className="border-b border-line hover:bg-hover">
                  <td className="py-2 tabular-nums text-faint">{r.issue ?? ""}</td>
                  <td className="py-2 pr-3 font-medium">
                    <button onClick={() => setOpen(open === r.key ? null : r.key)} aria-expanded={open === r.key} className="text-left hover:underline">
                      {r.title}
                    </button>
                  </td>
                  <td className="py-2 text-muted">{r.kind}</td>
                  <td className="py-2 text-right tabular-nums">{r.reward} USDC</td>
                  <td className="py-2 pl-4">
                    <span className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-1.5 pr-2 text-xs font-medium ${TAG[r.tone]}`}>
                      <span className={`h-2 w-2 rounded-full ${DOT[r.tone]}`} />
                      {r.state}
                    </span>
                  </td>
                  <td className="py-2 text-muted">{r.who ?? ""}</td>
                  <td className="py-2 text-right">
                    {r.pull !== undefined ? (
                      <button onClick={() => p.onMerge(r.pull!)} disabled={p.merging === r.pull} className="rounded-md bg-[#2383e2] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1b6fc4] disabled:opacity-60">
                        {p.merging === r.pull ? "Merging…" : `Merge PR #${r.pull}`}
                      </button>
                    ) : r.state === "Paid" && r.tx ? (
                      <span className="text-xs text-muted">Released from escrow</span>
                    ) : null}
                  </td>
                </tr>,
                open === r.key && (
                  <tr key={`${r.key}-detail`} className="border-b border-line bg-col-gray">
                    <td />
                    <td colSpan={6} className="py-3 pr-6">
                      <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                        <dt className="text-muted">Goal</dt>
                        <dd>{r.task.goal}</dd>
                        <dt className="text-muted">Done when</dt>
                        <dd>{r.task.doneWhen}</dd>
                        <dt className="text-muted">Files in scope</dt>
                        <dd className="font-mono text-xs">{r.task.scope.join("  ")}</dd>
                        {r.fundTx && (
                          <>
                            <dt className="text-muted">Escrow</dt>
                            <dd className="font-mono text-xs">{r.fundTx.slice(0, 18)}…</dd>
                          </>
                        )}
                        {r.payoutTx && (
                          <>
                            <dt className="text-muted">Payout</dt>
                            <dd className="font-mono text-xs">{r.payoutTx.slice(0, 18)}…</dd>
                          </>
                        )}
                      </dl>
                    </td>
                  </tr>
                ),
              ])}
            </tbody>
          </table>
        </section>
      ))}
    </div>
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
