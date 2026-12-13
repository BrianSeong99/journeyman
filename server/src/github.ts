import { Octokit } from "@octokit/rest";

export interface IssueInfo {
  number: number;
  title: string;
  state: "open" | "closed";
  labels: string[];
  url: string;
  /** The issue text. For a task this is the filled-in issue form. */
  body: string;
}

export interface PullInfo {
  number: number;
  title: string;
  body: string;
  author: string;
  /** Login of the last person to edit the description, or null if never edited. */
  bodyEditor: string | null;
  merged: boolean;
  /** Closed, whether merged or not. */
  closed: boolean;
  baseRef: string;
  defaultBranch: string;
  url: string;
}

/** Everything the server needs from GitHub. Small on purpose, so it can be faked. */
export interface GitHubClient {
  getIssue(repo: string, issue: number): Promise<IssueInfo | null>;
  getPull(repo: string, pr: number): Promise<PullInfo | null>;
  /** Paths the pull request changes. */
  getPullFiles(repo: string, pr: number): Promise<string[]>;
  comment(repo: string, issueOrPr: number, body: string): Promise<void>;
  /** Posts a comment, or rewrites the bot's earlier comment that carries the same marker. */
  upsertComment(repo: string, issueOrPr: number, marker: string, body: string): Promise<void>;
  addLabel(repo: string, issue: number, label: string): Promise<void>;
  removeLabel(repo: string, issue: number, label: string): Promise<void>;
  closeIssue(repo: string, issue: number): Promise<void>;
}

function split(repo: string) {
  const [owner, name] = repo.split("/");
  if (!owner || !name) throw new Error(`repo must look like owner/name, got "${repo}"`);
  return { owner, repo: name };
}

export class OctokitGitHub implements GitHubClient {
  private readonly octokit: Octokit;
  /**
   * `graphql: false` reads pull requests over REST only. REST does not say who last edited a
   * description, so the "edited by someone else" hold is skipped in that mode.
   * `login` is the account the bot posts as; without it the client asks GitHub once.
   */
  constructor(
    token: string,
    private readonly options: { graphql?: boolean; login?: string } = {},
  ) {
    this.octokit = new Octokit({ auth: token });
    if (options.login) this.me = Promise.resolve(options.login);
  }

  async getIssue(repo: string, issue: number): Promise<IssueInfo | null> {
    try {
      const { data } = await this.octokit.issues.get({ ...split(repo), issue_number: issue });
      if (data.pull_request) return null;
      return {
        number: data.number,
        title: data.title,
        state: data.state === "open" ? "open" : "closed",
        labels: data.labels.map((l) => (typeof l === "string" ? l : (l.name ?? ""))),
        url: data.html_url,
        body: data.body ?? "",
      };
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  }

  async getPull(repo: string, pr: number): Promise<PullInfo | null> {
    if (this.options.graphql === false) {
      try {
        const { data } = await this.octokit.pulls.get({ ...split(repo), pull_number: pr });
        return {
          number: data.number,
          title: data.title,
          body: data.body ?? "",
          author: data.user?.login ?? "",
          bodyEditor: null,
          merged: data.merged,
          closed: data.state === "closed",
          baseRef: data.base.ref,
          defaultBranch: data.base.repo.default_branch,
          url: data.html_url,
        };
      } catch (err) {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
      }
    }
    const q = `query($owner:String!,$repo:String!,$number:Int!){
      repository(owner:$owner,name:$repo){
        defaultBranchRef{name}
        pullRequest(number:$number){ number title body merged closed baseRefName url author{login} editor{login} }
      }
    }`;
    const res = await this.octokit.graphql<{
      repository: {
        defaultBranchRef: { name: string } | null;
        pullRequest: {
          number: number;
          title: string;
          body: string;
          merged: boolean;
          closed: boolean;
          baseRefName: string;
          url: string;
          author: { login: string } | null;
          editor: { login: string } | null;
        } | null;
      } | null;
    }>(q, { ...split(repo), number: pr });
    const p = res.repository?.pullRequest;
    if (!p) return null;
    return {
      number: p.number,
      title: p.title,
      body: p.body ?? "",
      author: p.author?.login ?? "",
      bodyEditor: p.editor?.login ?? null,
      merged: p.merged,
      closed: p.closed,
      baseRef: p.baseRefName,
      defaultBranch: res.repository?.defaultBranchRef?.name ?? "main",
      url: p.url,
    };
  }

  async getPullFiles(repo: string, pr: number) {
    const files = await this.octokit.paginate(this.octokit.pulls.listFiles, { ...split(repo), pull_number: pr, per_page: 100 });
    // A rename touches both names.
    return [...new Set(files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename])))];
  }

  async comment(repo: string, issueOrPr: number, body: string) {
    await this.octokit.issues.createComment({ ...split(repo), issue_number: issueOrPr, body });
  }

  private me?: Promise<string>;
  async upsertComment(repo: string, issueOrPr: number, marker: string, body: string) {
    // Only ever rewrite our own comment: anyone can paste the marker into theirs.
    this.me ??= this.octokit.users.getAuthenticated().then((r) => r.data.login);
    const me = await this.me.catch(() => null);
    const existing = me
      ? (await this.octokit.paginate(this.octokit.issues.listComments, { ...split(repo), issue_number: issueOrPr, per_page: 100 })).find((c) => c.user?.login === me && c.body?.includes(marker))
      : undefined;
    if (existing) await this.octokit.issues.updateComment({ ...split(repo), comment_id: existing.id, body });
    else await this.comment(repo, issueOrPr, body);
  }
  async addLabel(repo: string, issue: number, label: string) {
    await this.octokit.issues.addLabels({ ...split(repo), issue_number: issue, labels: [label] });
  }
  async removeLabel(repo: string, issue: number, label: string) {
    await this.octokit.issues.removeLabel({ ...split(repo), issue_number: issue, name: label }).catch(() => {});
  }
  async closeIssue(repo: string, issue: number) {
    await this.octokit.issues.update({ ...split(repo), issue_number: issue, state: "closed", state_reason: "completed" });
  }
}

/** In-memory GitHub for tests and the local demo. Records what the bot said. */
export class FakeGitHub implements GitHubClient {
  issues = new Map<string, IssueInfo>();
  pulls = new Map<string, PullInfo>();
  comments: { repo: string; number: number; body: string; author: string; edits: number }[] = [];
  files = new Map<string, string[]>();
  /** Login the bot posts as. */
  readonly botLogin = "journeyman-bot";

  private key = (repo: string, n: number) => `${repo.toLowerCase()}#${n}`;

  addIssue(repo: string, issue: Partial<IssueInfo> & { number: number }) {
    this.issues.set(this.key(repo, issue.number), {
      title: `Issue ${issue.number}`,
      state: "open",
      labels: [],
      url: `https://github.com/${repo}/issues/${issue.number}`,
      body: "### Goal\n\nMake the failing test pass.\n\n### Done when\n\n`npm test` passes.\n\n### Files in scope\n\nsrc/\ntest/\n\n### Size\n\nS (under an hour)",
      ...issue,
    });
  }
  addPull(repo: string, pull: Partial<PullInfo> & { number: number }) {
    this.pulls.set(this.key(repo, pull.number), {
      title: `PR ${pull.number}`,
      body: "",
      author: "worker-agent",
      bodyEditor: null,
      merged: false,
      closed: pull.merged ?? false,
      baseRef: "main",
      defaultBranch: "main",
      url: `https://github.com/${repo}/pull/${pull.number}`,
      ...pull,
    });
  }

  async getIssue(repo: string, issue: number) {
    return this.issues.get(this.key(repo, issue)) ?? null;
  }
  async getPull(repo: string, pr: number) {
    return this.pulls.get(this.key(repo, pr)) ?? null;
  }
  async getPullFiles(repo: string, pr: number) {
    return this.files.get(this.key(repo, pr)) ?? [];
  }
  async comment(repo: string, number: number, body: string) {
    this.comments.push({ repo: repo.toLowerCase(), number, body, author: this.botLogin, edits: 0 });
  }
  async upsertComment(repo: string, number: number, marker: string, body: string) {
    const existing = this.comments.find((c) => c.repo === repo.toLowerCase() && c.number === number && c.author === this.botLogin && c.body.includes(marker));
    if (!existing) return this.comment(repo, number, body);
    if (existing.body !== body) existing.edits++;
    existing.body = body;
  }
  async addLabel(repo: string, issue: number, label: string) {
    const i = this.issues.get(this.key(repo, issue));
    if (i && !i.labels.includes(label)) i.labels.push(label);
  }
  async removeLabel(repo: string, issue: number, label: string) {
    const i = this.issues.get(this.key(repo, issue));
    if (i) i.labels = i.labels.filter((l) => l !== label);
  }
  async closeIssue(repo: string, issue: number) {
    const i = this.issues.get(this.key(repo, issue));
    if (i) i.state = "closed";
  }
}

/** Issue numbers a PR description says it closes: "Fixes #12", "closes #3", "Resolves #7". */
export function linkedIssues(body: string): number[] {
  const out = new Set<number>();
  for (const m of body.matchAll(/\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi)) out.add(Number(m[1]));
  return [...out];
}

/** The payout wallet a PR description names: "Payout: 0x…" or "Wallet: 0x…". */
export function payoutWallet(body: string): `0x${string}` | null {
  const m = body.match(/\b(?:payout|wallet)\b[^\n0]*?(0x[a-fA-F0-9]{40})\b/i);
  return m ? (m[1] as `0x${string}`) : null;
}
