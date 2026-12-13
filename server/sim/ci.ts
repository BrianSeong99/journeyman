/**
 * The simulated program's CI: applies a pull request's files to a scratch copy
 * of targets/ and runs the real `forge test` there, public and hidden tests both.
 */
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import bugList from "./bugs.json" with { type: "json" };

export interface Bug {
  id: string;
  target: string;
  file: string;
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  impact: string;
  test: string;
  hiddenTest: string;
  fixed: string;
  vulnerable: string;
}
export const BUGS = bugList as Bug[];
/** Reward by severity, in units of 0.00001 USDC. */
export const REWARD_UNITS = { critical: 50, high: 20, medium: 5, low: 1 } as const;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TARGETS = join(ROOT, "targets");
const WORK = join(ROOT, ".ci-targets");

export interface CiResult {
  green: boolean;
  /** The public tests pass; only CI's hidden ones can still fail. */
  publicGreen: boolean;
  failed: string[];
  seconds: number;
}

export class Ci {
  /** The default branch: every file a pull request may touch. */
  readonly main = new Map<string, string>();
  readonly fixed = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  runs = 0;

  constructor() {
    rmSync(WORK, { recursive: true, force: true });
    mkdirSync(join(WORK, "test", "hidden"), { recursive: true });
    mkdirSync(join(WORK, "src"), { recursive: true });
    cpSync(join(TARGETS, "foundry.toml"), join(WORK, "foundry.toml"));
    cpSync(join(TARGETS, "test"), join(WORK, "test"), { recursive: true, filter: (src) => !/[\\/]hidden([\\/]|$)/.test(src.slice(TARGETS.length)) });
    cpSync(join(TARGETS, "hidden", "Hidden.t.sol"), join(WORK, "test", "hidden", "Hidden.t.sol"));
    for (const dir of ["src", "test"]) {
      for (const name of readdirSync(join(TARGETS, dir))) if (name.endsWith(".sol")) this.main.set(`${dir}/${name}`, readFileSync(join(TARGETS, dir, name), "utf8"));
    }
  }

  private forge(files: Map<string, string>): Promise<{ failed: Set<string>; seconds: number }> {
    const run = this.queue.then(
      () =>
        new Promise<{ failed: Set<string>; seconds: number }>((resolve, reject) => {
          // CI always tests the submitted sources against its own copy of the tests.
          for (const [path, content] of files) if (path.startsWith("src/")) writeFileSync(join(WORK, path), content);
          const started = Date.now();
          this.runs++;
          execFile("forge", ["test", "--json"], { cwd: WORK, maxBuffer: 64 * 1024 * 1024 }, (_err, stdout, stderr) => {
            const at = stdout.indexOf("{");
            if (at < 0) return reject(new Error(`forge test produced no result: ${stderr.slice(0, 400)}`));
            const failed = new Set<string>();
            const suites = JSON.parse(stdout.slice(at)) as Record<string, { test_results: Record<string, { status: string }> }>;
            for (const suite of Object.values(suites)) for (const [name, t] of Object.entries(suite.test_results)) if (t.status !== "Success") failed.add(name.split("(")[0]!);
            resolve({ failed, seconds: (Date.now() - started) / 1000 });
          });
        }),
    );
    this.queue = run.catch(() => {});
    return run;
  }

  /** Would the default branch plus these changes satisfy the bounty for `bug`, without breaking anything that passes today? */
  async check(bug: Bug, changes: Record<string, string>): Promise<CiResult> {
    const files = new Map([...this.main, ...Object.entries(changes)]);
    const { failed, seconds } = await this.forge(files);
    // Properties of bugs nobody has fixed yet are expected to fail.
    const open = new Set(BUGS.filter((b) => b.id !== bug.id && !this.fixed.has(b.id)).flatMap((b) => [b.test, b.hiddenTest]));
    const counted = [...failed].filter((name) => !open.has(name));
    return { green: counted.length === 0, publicGreen: counted.every((name) => name.includes("hidden")), failed: counted, seconds };
  }

  merge(bug: Bug, changes: Record<string, string>) {
    for (const [path, content] of Object.entries(changes)) this.main.set(path, content);
    this.fixed.add(bug.id);
  }

  /** Every test on the default branch as it stands. */
  async status() {
    const { failed, seconds } = await this.forge(this.main);
    return { failed: [...failed], seconds };
  }
}
