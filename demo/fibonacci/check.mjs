#!/usr/bin/env node
/**
 * Checks every Fibonacci implementation against cases.json.
 *
 *   node demo/fibonacci/check.mjs              every language folder that has a run.sh
 *   node demo/fibonacci/check.mjs python rust  only these
 *
 * In CI the checker and the cases come from the base branch and the implementations from the
 * pull request (--impl <dir>), so a pull request can't change the test it is judged by.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = args.indexOf("--impl");
const implDir = flag >= 0 ? resolve(args.splice(flag, 2)[1]) : here;
const cases = JSON.parse(readFileSync(join(here, "cases.json"), "utf8"));

const languages = args.length ? args : readdirSync(implDir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(implDir, d.name, "run.sh"))).map((d) => d.name).sort();
if (languages.length === 0) (console.error(`No language folders with a run.sh in ${implDir}`), process.exit(1));

const run = (lang, argv) => spawnSync("bash", [join(implDir, lang, "run.sh"), ...argv], { encoding: "utf8", timeout: 60_000 });

let failed = 0;
for (const lang of languages) {
  if (!existsSync(join(implDir, lang, "run.sh"))) {
    console.log(`✗ ${lang}: no ${lang}/run.sh`);
    failed++;
    continue;
  }
  const problems = [];
  for (const { n, out } of cases.valid) {
    const r = run(lang, [n]);
    const got = (r.stdout ?? "").trim();
    if (r.status !== 0 || got !== out) problems.push(`fib(${n}): expected ${out}, got ${got || "nothing"} (exit ${r.status})${r.stderr ? ` ${r.stderr.trim().split("\n")[0]}` : ""}`);
  }
  for (const n of cases.invalid) {
    const r = run(lang, [n]);
    if (r.status !== 1 || (r.stdout ?? "").trim() !== "") problems.push(`"${n}" should print nothing and exit 1, got exit ${r.status}${r.stdout?.trim() ? ` and "${r.stdout.trim()}"` : ""}`);
  }
  if (cases.noArgument) {
    const r = run(lang, []);
    if (r.status !== 1) problems.push(`no argument should exit 1, got exit ${r.status}`);
  }
  if (problems.length) {
    failed++;
    console.log(`✗ ${lang}`);
    for (const p of problems) console.log(`    ${p}`);
  } else {
    console.log(`✓ ${lang}: ${cases.valid.length + cases.invalid.length + (cases.noArgument ? 1 : 0)} cases`);
  }
}
process.exit(failed ? 1 : 0);
