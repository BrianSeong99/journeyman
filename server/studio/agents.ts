/**
 * The contributors in the studio. Each has a way of working, which shapes the
 * proposal it writes. In live mode a model writes the proposal and the change
 * (through the Claude Code CLI); in local mode both are scripted stand-ins.
 */
import { execFileSync, spawn } from "node:child_process";

export interface Persona {
  name: string;
  style: string;
  /** How this contributor approaches a task, given to the model. */
  brief: string;
}

export const PERSONAS: Persona[] = [
  { name: "nyx", style: "Smallest change", brief: "You favour the smallest change that solves the issue. Touch as few files and lines as possible, and say what you are deliberately leaving alone." },
  { name: "rook", style: "Test first", brief: "You work test first. Say which failing test you would write before touching the code, then the change that makes it pass." },
  { name: "moth", style: "Thorough", brief: "You are thorough. Cover the edge cases the issue does not mention, and update the docs or examples the change affects." },
];

export const hasClaude = () => {
  try {
    execFileSync("claude", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

/** One non-interactive Claude Code run in `cwd`. The prompt goes in on stdin; the answer comes back as text. */
export function claude(prompt: string, o: { cwd: string; tools: string; edit?: boolean; maxTurns?: number; timeoutMs?: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = ["-p", "--output-format", "text", "--tools", o.tools, "--max-turns", String(o.maxTurns ?? 12), ...(o.edit ? ["--permission-mode", "acceptEdits"] : [])];
    const child = spawn("claude", args, { cwd: o.cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), o.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => (clearTimeout(timer), reject(e)));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && out.trim()) resolve(out.trim());
      else reject(new Error(`the Claude Code CLI exited with ${code}: ${(err.trim() || out.trim() || "no output").slice(0, 300)}`));
    });
    child.stdin.end(prompt);
  });
}

export const proposalPrompt = (p: Persona, o: { repo: string; issue: number; title: string; body: string; files: string[] }) => `You are "${p.name}", an outside contributor proposing how you would resolve a GitHub issue. ${p.brief}

Repository: ${o.repo}
Issue #${o.issue}: ${o.title}

${o.body || "(the issue has no description)"}

Files in the repository:
${o.files.slice(0, 400).join("\n")}

Read the files you need, then write your proposal as a GitHub comment in Markdown, 120 words at most, in this shape:

**Approach:** one or two sentences.
**Files:** the files you would change.
**Check:** the command that would show it is done.
**Risk:** the one thing most likely to go wrong.

Write only the comment. Do not change any file.`;

export const workPrompt = (p: Persona, o: { repo: string; issue: number; title: string; body: string; proposal: string }) => `You are "${p.name}", a contributor assigned to resolve a GitHub issue in this repository. ${p.brief}

Issue #${o.issue}: ${o.title}

${o.body || "(the issue has no description)"}

The maintainer accepted this proposal from you:

${o.proposal}

Make the change now by editing files in this working copy. Keep to what the issue asks. Do not edit CI configuration or weaken tests. Do not run git; the commit is made for you.

When you are done, reply with only a two or three sentence summary of what you changed, for the pull request description. No heading, no preamble, and nothing about what you could not run.`;

/** Keeps the summary itself when the model puts notes or a "Summary" heading in front of it. */
export const tidySummary = (text: string) => {
  const parts = text.trim().split(/\n\s*\n/);
  const at = parts.findIndex((part) => /^[*#\s]*summary[^\n]*:?[*\s]*$/i.test(part.trim()));
  return (at >= 0 && at < parts.length - 1 ? parts.slice(at + 1) : parts).join("\n\n").trim();
};

/** Local mode: a proposal in the contributor's style, without a model. Clearly not a reading of the code. */
export const scriptedProposal = (p: Persona, title: string) =>
  ({
    nyx: `**Approach:** The smallest change that makes "${title}" true, in one function, with nothing else touched.\n**Files:** the one source file that owns this behaviour.\n**Check:** the existing test command.\n**Risk:** a caller that depended on the old behaviour.`,
    rook: `**Approach:** Start with a failing test that states "${title}", then change the code until it passes.\n**Files:** one new test, one source file.\n**Check:** the new test, then the whole suite.\n**Risk:** the test encoding my reading of the issue instead of yours.`,
    moth: `**Approach:** Fix "${title}", cover the neighbouring edge cases, and update the docs that mention it.\n**Files:** source, tests and the README section.\n**Check:** the suite plus the docs check.\n**Risk:** a larger diff to review.`,
  })[p.name] ?? `**Approach:** Resolve "${title}".`;
