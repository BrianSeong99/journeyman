/**
 * The demo project's CI: applies a pull request's files to a scratch copy of
 * demo/hashwick-start and runs its real test suite there, public and hidden tests both.
 */
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import taskList from "./tasks.json" with { type: "json" };

export interface TaskSpec {
  id: string;
  kind: "bug" | "feature" | "docs" | "example";
  /** Reward in units of 0.00001 USDC. */
  units: number;
  title: string;
  goal: string;
  /** Files a pull request may change, relative to the project. */
  scope: string[];
  /** The answer key: what turns the published file into the finished one. `published: null` means the file does not exist yet. */
  changes: { file: string; fixed: string; published: string | null }[];
}
export const TASKS = taskList as TaskSpec[];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const REPO_ROOT = ROOT;
const SOURCE_DIRS = ["src", "examples", "docs"];

export interface CiResult {
  green: boolean;
  /** The public tests pass; only CI's hidden ones still fail. */
  publicGreen: boolean;
  failed: string[];
  seconds: number;
}

function walk(dir: string, base = dir): string[] {
  // examples/ does not exist until someone finishes an example task.
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full, base) : [full.slice(base.length + 1)];
  });
}

export class Ci {
  /** The default branch: every file a pull request may touch, by path inside the project. */
  readonly main = new Map<string, string>();
  readonly done = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  runs = 0;
  private readonly work: string;

  /** `dir` is the project's folder inside the repository. Each folder gets its own scratch copy. */
  constructor(
    readonly dir = "demo/hashwick-start",
    /** Where the repository is checked out, if not this one. The scratch copy always lives beside this code so it can find the test runner. */
    sourceRoot = ROOT,
  ) {
    const PROJECT = join(sourceRoot, dir);
    const WORK = (this.work = join(ROOT, `.ci-${dir.replace(/[^a-z0-9]+/gi, "-")}`));
    rmSync(WORK, { recursive: true, force: true });
    mkdirSync(join(WORK, "test", "hidden"), { recursive: true });
    for (const file of ["package.json", "vitest.config.ts"]) cpSync(join(PROJECT, file), join(WORK, file));
    // CI keeps its own copy of the tests; a pull request cannot change what it is judged by.
    for (const name of readdirSync(join(PROJECT, "test"))) if (name.endsWith(".test.ts")) cpSync(join(PROJECT, "test", name), join(WORK, "test", name));
    cpSync(join(PROJECT, "hidden", "hidden.test.ts"), join(WORK, "test", "hidden", "hidden.test.ts"));
    this.main.set("README.md", readFileSync(join(PROJECT, "README.md"), "utf8"));
    for (const dir of [...SOURCE_DIRS, "test"]) {
      for (const rel of walk(join(PROJECT, dir))) if (!rel.startsWith("hidden")) this.main.set(`${dir}/${rel}`, readFileSync(join(PROJECT, dir, rel), "utf8"));
    }
  }

  private test(files: Map<string, string>): Promise<{ failed: Set<string>; seconds: number }> {
    const run = this.queue.then(
      () =>
        new Promise<{ failed: Set<string>; seconds: number }>((resolve, reject) => {
          const WORK = this.work;
          for (const dir of SOURCE_DIRS) rmSync(join(WORK, dir), { recursive: true, force: true });
          for (const [path, content] of files) {
            if (path.startsWith("test/")) continue;
            mkdirSync(dirname(join(WORK, path)), { recursive: true });
            writeFileSync(join(WORK, path), content);
          }
          const report = join(WORK, ".result.json");
          rmSync(report, { force: true });
          const started = Date.now();
          this.runs++;
          execFile(join(ROOT, "node_modules", ".bin", "vitest"), ["run", "--reporter=json", `--outputFile=${report}`], { cwd: WORK, maxBuffer: 64 * 1024 * 1024 }, (_err, _stdout, stderr) => {
            let parsed: { testResults: { name: string; assertionResults: { title: string; status: string }[] }[] };
            try {
              parsed = JSON.parse(readFileSync(report, "utf8"));
            } catch {
              return reject(new Error(`the test run produced no report: ${stderr.slice(0, 400)}`));
            }
            const failed = new Set<string>();
            for (const file of parsed.testResults) {
              if (file.assertionResults.length === 0) failed.add(`could not load ${file.name.slice(WORK.length + 1)}`);
              for (const t of file.assertionResults) if (t.status !== "passed") failed.add(t.title.split(":")[0]!);
            }
            resolve({ failed, seconds: (Date.now() - started) / 1000 });
          });
        }),
    );
    this.queue = run.catch(() => {});
    return run;
  }

  /** Would the default branch plus these changes finish `task`, without breaking anything that passes today? */
  async check(task: TaskSpec, changes: Record<string, string>, _pullRequest?: number): Promise<CiResult> {
    const files = new Map([...this.main, ...Object.entries(changes)]);
    const { failed, seconds } = await this.test(files);
    // Tests for tasks nobody has finished yet are expected to fail.
    const open = new Set(TASKS.filter((t) => t.id !== task.id && !this.done.has(t.id)).flatMap((t) => [t.id, `hidden ${t.id}`]));
    const counted = [...failed].filter((name) => !open.has(name));
    return { green: counted.length === 0, publicGreen: counted.every((name) => name.startsWith("hidden")), failed: counted, seconds };
  }

  merge(task: TaskSpec, changes: Record<string, string>) {
    for (const [path, content] of Object.entries(changes)) this.main.set(path, content);
    this.done.add(task.id);
  }

  /** Every test on the default branch as it stands. */
  async status() {
    const { failed, seconds } = await this.test(this.main);
    return { failed: [...failed], seconds };
  }
}
