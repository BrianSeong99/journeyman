import { Octokit } from "@octokit/rest";

export interface IssueInfo {
  number: number;
  title: string;
  state: "open" | "closed";
  labels: string[];
  url: string;
}

export interface PullInfo {
  number: number;
  title: string;
  body: string;
  author: string;
  /** Login of the last person to edit the description, or null if never edited. */
  bodyEditor: string | null;
  merged: boolean;
  baseRef: string;
  defaultBranch: string;
  url: string;
}

/** Everything the server needs from GitHub. Small on purpose, so it can be faked. */
export interface GitHubClient {
  getIssue(repo: string, issue: number): Promise<IssueInfo | null>;
  getPull(repo: string, pr: number): Promise<PullInfo | null>;
  comment(repo: string, issueOrPr: number, body: string): Promise<void>;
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
  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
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
      };
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  }

  async getPull(repo: string, pr: number): Promise<PullInfo | null> {
    const q = `query($owner:String!,$repo:String!,$number:Int!){
      repository(owner:$owner,name:$repo){
        defaultBranchRef{name}
        pullRequest(number:$number){ number title body merged baseRefName url author{login} editor{login} }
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
      baseRef: p.baseRefName,
      defaultBranch: res.repository?.defaultBranchRef?.name ?? "main",
      url: p.url,
    };
  }

  async comment(repo: string, issueOrPr: number, body: string) {
    await this.octokit.issues.createComment({ ...split(repo), issue_number: issueOrPr, body });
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
  comments: { repo: string; number: number; body: string }[] = [];

  private key = (repo: string, n: number) => `${repo.toLowerCase()}#${n}`;

  addIssue(repo: string, issue: Partial<IssueInfo> & { number: number }) {
    this.issues.set(this.key(repo, issue.number), {
      title: `Issue ${issue.number}`,
      state: "open",
      labels: [],
      url: `https://github.com/${repo}/issues/${issue.number}`,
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
  async comment(repo: string, number: number, body: string) {
    this.comments.push({ repo, number, body });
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
