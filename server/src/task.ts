/**
 * Reads the pieces of the workflow that live in plain text: the issue form,
 * the pull request template and slash commands in comments.
 */

export interface Task {
  goal: string;
  doneWhen: string;
  /** Path patterns the pull request may change. */
  scope: string[];
  outOfScope: string;
  size: "S" | "M" | "L" | null;
  /** The kind of task (bug, feature, docs, example), or any one-word tag a project uses to sort its work. */
  role: string | null;
  severity: Severity | null;
  /** Required sections that are empty. */
  missing: string[];
}

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

const EMPTY = /^(_no response_|n\/a|none|todo|tbd)?$/i;

/** GitHub renders an issue form as "### Label\n\nvalue" blocks. */
function sections(body: string): Map<string, string> {
  const out = new Map<string, string>();
  const parts = body.replace(/\r\n/g, "\n").split(/^#{2,3}[ \t]+(.+?)[ \t]*$/m);
  for (let i = 1; i < parts.length; i += 2) out.set(parts[i]!.trim().toLowerCase(), (parts[i + 1] ?? "").trim());
  return out;
}

function scopePatterns(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").trim();
    if (!line || line.startsWith("```")) continue;
    // "src/divide.ts (add cases only)" -> "src/divide.ts"
    const token = line.replace(/`/g, "").split(/\s+/)[0]!;
    if (/^[\w.@*/-]+$/.test(token) && /[\w*]/.test(token)) out.push(token.replace(/^\.\//, ""));
  }
  return out;
}

export function parseTask(body: string): Task {
  const s = sections(body ?? "");
  const text = (name: string) => {
    const v = s.get(name) ?? "";
    return EMPTY.test(v.trim()) ? "" : v;
  };
  const goal = text("goal");
  const doneWhen = text("done when");
  const scope = scopePatterns(text("files in scope"));
  const sizeLetter = text("size").trim().charAt(0).toUpperCase();
  const word = (name: string) => text(name).trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9-]/g, "") ?? "";
  const role = word("kind") || word("target") || word("role") || null;
  const severityWord = word("severity");
  const severity = (SEVERITIES as readonly string[]).includes(severityWord) ? (severityWord as Severity) : null;
  const missing: string[] = [];
  if (!goal) missing.push("Goal");
  if (!doneWhen) missing.push("Done when");
  if (scope.length === 0) missing.push("Files in scope");
  return { goal, doneWhen, scope, outOfScope: text("out of scope"), size: sizeLetter === "S" || sizeLetter === "M" || sizeLetter === "L" ? sizeLetter : null, role, severity, missing };
}

function matches(path: string, pattern: string): boolean {
  if (pattern.endsWith("/")) return path.startsWith(pattern);
  if (!pattern.includes("*")) return path === pattern || path.startsWith(pattern + "/");
  const re = pattern
    .split(/(\*\*\/?|\*)/)
    .map((part) => (part === "**/" ? "(?:.*/)?" : part === "**" ? ".*" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${re}$`).test(path);
}

/** Files a pull request changed that the issue did not list. */
export function outsideScope(files: string[], scope: string[]): string[] {
  return files.filter((f) => !scope.some((p) => matches(f, p)));
}

/** "/claim" or "/unclaim" as the first line of a comment, alone on that line. */
export function parseCommand(body: string): "claim" | "unclaim" | null {
  const first = (body ?? "").trim().split("\n")[0]!.trim().toLowerCase();
  return first === "/claim" ? "claim" : first === "/unclaim" ? "unclaim" : null;
}

/** Who the pull request template says wrote it. */
export function submittedBy(body: string): "person" | "agent" | null {
  const ticked = (word: string) => new RegExp(`^\\s*[-*]\\s*\\[[xX]\\]\\s*(?:a|an)\\s+${word}\\b`, "im").test(body ?? "");
  const person = ticked("person");
  const agent = ticked("agent");
  return person === agent ? null : person ? "person" : "agent";
}
