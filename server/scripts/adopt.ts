/**
 * Copies the files that open a repository to paid outside contributors into it:
 * the task form, the pull request template, the label list, and the rules for
 * people (CONTRIBUTING.md) and for coding agents (AGENTS.md).
 *
 *   npm run adopt -- /path/to/your/repo            copy what is not there yet
 *   npm run adopt -- /path/to/your/repo --force    overwrite files that already exist
 *
 * It only writes files. Committing and pushing them is yours to do.
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const KIT = [
  [".github/ISSUE_TEMPLATE/bounty.yml", "the form a task is posted with: goal, done when, files in scope, size"],
  [".github/PULL_REQUEST_TEMPLATE.md", "asks for the two lines that matter: Fixes #N and Payout: 0x…"],
  [".github/labels.yml", "bounty, funded, claimed, in-review, paid, refunded, needs-info"],
  ["CONTRIBUTING.md", "the rules for anyone working a task"],
  ["AGENTS.md", "the same rules, short, for coding agents"],
] as const;

/** Files whose copy in this repository is written for working on Journeyman itself; adopters get the template. */
const SOURCE: Record<string, string> = { "AGENTS.md": "server/adopt/AGENTS.md" };

const args = process.argv.slice(2);
const force = args.includes("--force");
const target = args.find((a) => !a.startsWith("--"));
if (!target) (console.error("usage: npm run adopt -- /path/to/your/repo [--force]"), process.exit(1));
const to = resolve(process.env.INIT_CWD ?? process.cwd(), target);
if (!existsSync(join(to, ".git"))) (console.error(`${to} is not a git repository`), process.exit(1));
const from = new URL("../../", import.meta.url).pathname;

for (const [file, what] of KIT) {
  const dest = join(to, file);
  if (existsSync(dest) && !force) {
    console.log(`kept     ${file}  (already there; --force to replace)`);
    continue;
  }
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(from, SOURCE[file] ?? file), dest);
  console.log(`added    ${file}  ${what}`);
}
console.log(`
Next, in ${to}:
  git add -A && git commit -m "Open tasks to paid contributors"
  git push
Then create the labels on GitHub:
  GITHUB_TOKEN=$(gh auth token) npm run labels -- owner/repo
`);
