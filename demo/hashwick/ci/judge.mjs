// Judges a pull request against demo/hashwick. Run by .github/workflows/demo-hashwick.yml.
//
//   node judge.mjs <base project dir> <head project dir> <vitest binary>
//
// A pull request passes when the tests its task names pass, and nothing that passes on the
// base branch breaks. The tests always come from the base branch, so a pull request cannot
// change what it is judged by. Tests that belong to other open tasks fail on both sides and
// are ignored.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const [base, head, vitest] = process.argv.slice(2);
const say = (line) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n");
};
const fail = (why) => {
  say(`**Not accepted.** ${why}`);
  process.exit(1);
};

// Which task? The pull request says "Fixes #N"; issue N's "Done when" names the tests.
const issue = /\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?)\s+#(\d+)/i.exec(process.env.PR_BODY ?? "")?.[1];
if (!issue) fail('The description needs a "Fixes #<issue>" line.');
const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/issues/${issue}`, {
  headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
});
if (!res.ok) fail(`Could not read issue #${issue} (${res.status}).`);
const pattern = /vitest run -t "([^"]+)"/.exec((await res.json()).body ?? "")?.[1];
if (!pattern) fail(`Issue #${issue} has no \`vitest run -t "..."\` command under "Done when".`);

function run(dir, label) {
  // Both sides are tested with the base branch's tests, public and hidden.
  if (dir !== base) {
    rmSync(join(dir, "test"), { recursive: true, force: true });
    cpSync(join(base, "test"), join(dir, "test"), { recursive: true });
    for (const file of ["vitest.config.ts", "package.json"]) cpSync(join(base, file), join(dir, file));
  }
  mkdirSync(join(dir, "test", "hidden"), { recursive: true });
  cpSync(join(base, "hidden", "hidden.test.ts"), join(dir, "test", "hidden", "hidden.test.ts"));
  const report = join(dir, ".result.json");
  rmSync(report, { force: true });
  let trouble = "";
  try {
    execFileSync(vitest, ["run", "--reporter=json", `--outputFile=${report}`], { cwd: dir, stdio: "pipe" });
  } catch (err) {
    // a failing test exits non-zero; the report still says which
    trouble = String(err.stderr ?? err.message).slice(0, 600);
  }
  if (!existsSync(report)) fail(`The test runner did not start for ${label.toLowerCase()}: ${trouble}`);
  const out = new Map();
  for (const file of JSON.parse(readFileSync(report, "utf8")).testResults) {
    if (file.assertionResults.length === 0) out.set(`(could not load ${file.name.slice(dir.length + 1)})`, false);
    for (const t of file.assertionResults) out.set(t.title, t.status === "passed");
  }
  say(`${label}: ${[...out.values()].filter(Boolean).length} of ${out.size} tests pass`);
  return out;
}

const before = run(base, "Base branch");
const after = run(head, "This pull request");
const broken = [...before].filter(([title, ok]) => ok && after.get(title) !== true).map(([title]) => title);
const mine = [...after].filter(([title]) => title.includes(pattern));
const unfinished = mine.filter(([, ok]) => !ok).map(([title]) => title);

if (mine.length === 0) fail(`No test matches "${pattern}".`);
if (broken.length) fail(`These tests pass on the base branch and fail here: ${broken.join("; ")}`);
if (unfinished.length) fail(`The task's tests still fail: ${unfinished.join("; ")}`);
say(`**Accepted for #${issue}.** ${mine.length} task test${mine.length === 1 ? "" : "s"} matching "${pattern}" pass, and nothing that passed before is broken.`);
