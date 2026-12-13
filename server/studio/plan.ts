/**
 * Turns a brief into milestones and tasks. Three sources, in order:
 * a built-in example when the brief is one, a model when ANTHROPIC_API_KEY is set,
 * and otherwise a plain outline split so the flow still works with no key.
 */
import { z } from "zod";
import { EXAMPLES, type Milestone } from "./examples.js";

export interface Plan {
  source: "example" | "model" | "outline";
  note?: string;
  milestones: Milestone[];
}

const taskSchema = z.object({
  title: z.string().min(4).max(120),
  kind: z.enum(["Feature", "Bug", "Docs", "Example", "Test"]),
  goal: z.string().min(4).max(400),
  doneWhen: z.string().min(4).max(200),
  scope: z.array(z.string().min(1).max(80)).min(1).max(6),
  size: z.enum(["S", "M"]),
  reward: z.string().regex(/^\d{1,2}(\.\d{1,6})?$/),
});
const planSchema = z.object({ milestones: z.array(z.object({ name: z.string().min(2).max(80), tasks: z.array(taskSchema).min(1).max(6) })).min(1).max(4) });

const SYSTEM = `You break a product brief into tasks for outside contributors who have never seen the repository.
Return only JSON: {"milestones":[{"name":string,"tasks":[{"title","kind","goal","doneWhen","scope","size","reward"}]}]}.
Rules: 2 to 3 milestones, 2 to 4 tasks each. Each task takes under two hours. "kind" is one of Feature, Bug, Docs, Example, Test.
"doneWhen" is one shell command in backticks that exits 0 when the task is done, followed by " passes.".
"scope" lists the files or folders the task may change; never include test config or CI.
"size" is S (under an hour) or M (one to two hours). "reward" is USDC as a decimal string between 0.01 and 0.20, larger for M.`;

async function fromModel(repo: string, brief: string): Promise<Milestone[]> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.STUDIO_MODEL ?? "claude-sonnet-5-5",
      max_tokens: 2500,
      system: SYSTEM,
      messages: [{ role: "user", content: `Repository: ${repo}\n\nBrief:\n${brief}` }],
    }),
  });
  if (!res.ok) throw new Error(`the model answered ${res.status}`);
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = data.content.find((c) => c.type === "text")?.text ?? "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("the model did not return JSON");
  return planSchema.parse(JSON.parse(text.slice(start, end + 1))).milestones;
}

/** No model: one task per bullet or sentence of the brief, so the rest of the flow can still be tried. */
function outline(brief: string): Milestone[] {
  const parts = brief
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[-*\d.)\s]+/, "").trim())
    .filter((s) => s.length > 12)
    .slice(0, 6);
  const lines = parts.length ? parts : [brief.trim() || "Describe the first thing to build"];
  const tasks = lines.map((line, i) => ({
    title: line.length > 70 ? `${line.slice(0, 67).trimEnd()}…` : line.replace(/[.!?]$/, ""),
    kind: "Feature" as const,
    goal: line,
    doneWhen: `\`npm test -- task-${i + 1}\` passes.`,
    scope: ["src/", "test/"],
    size: "S" as const,
    reward: "0.05",
  }));
  const half = Math.ceil(tasks.length / 2);
  return tasks.length > 3 ? [{ name: "Milestone 1", tasks: tasks.slice(0, half) }, { name: "Milestone 2", tasks: tasks.slice(half) }] : [{ name: "Milestone 1", tasks }];
}

export async function makePlan(repo: string, brief: string, exampleId?: string): Promise<Plan> {
  const example = EXAMPLES.find((e) => e.id === exampleId) ?? EXAMPLES.find((e) => e.brief === brief.trim());
  if (example) return { source: "example", milestones: example.milestones };
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      return { source: "model", milestones: await fromModel(repo, brief) };
    } catch (err) {
      return { source: "outline", note: `The model could not plan this (${(err as Error).message}), so this is a plain split of your brief.`, milestones: outline(brief) };
    }
  }
  return { source: "outline", note: "No ANTHROPIC_API_KEY is set, so this is a plain split of your brief: one task per sentence. Set the key to have a model plan it.", milestones: outline(brief) };
}

const SIZES = { S: "S (under an hour)", M: "M (one to two hours)" };
/** The issue body, in the same sections the repository's task form produces. */
export const issueBody = (t: Milestone["tasks"][number]) =>
  [`### Goal`, ``, t.goal, ``, `### Done when`, ``, t.doneWhen, ``, `### Files in scope`, ``, ...t.scope, ``, `### Out of scope`, ``, `Test config and CI.`, ``, `### Kind`, ``, t.kind, ``, `### Size`, ``, SIZES[t.size]].join("\n");
