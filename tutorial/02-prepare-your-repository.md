# 2. Prepare your repository

Before money is involved, a stranger needs to be able to finish a task without asking you anything. That comes down to three things: every task says how "done" is checked, every pull request names who gets paid, and the rules are written where people and agents will read them.

## Do it with a coding agent

```text
Prepare my repository at <path to my repo> (GitHub: <owner/repo>) for paid
contributors, using Journeyman.

1. If there's no Journeyman checkout yet, clone
   https://github.com/BrianSeong99/journeyman and run `make setup` in it.
2. Check the GitHub CLI is installed and signed in (`gh auth status`). If
   not, tell me to run `gh auth login` and wait.
3. From the Journeyman folder, run `npm run adopt -- <path to my repo>`
   and show me which files were added and which were kept.
4. Run `GITHUB_TOKEN=$(gh auth token) npm run labels -- <owner/repo>`.
5. Summarize the rules in the added CONTRIBUTING.md in five bullets.
6. Don't commit or push. Tell me the git commands to do it myself.
```

## Or run the commands yourself

From your Journeyman checkout (see [step 1](01-run-the-studio.md)):

```bash
npm run adopt -- /path/to/your/repo
GITHUB_TOKEN=$(gh auth token) npm run labels -- owner/repo
```

`adopt` copies five files into your repository's folder. Files you already have are kept, not overwritten. Nothing is committed or pushed: review the files, change what you disagree with, and push them yourself. `labels` creates the labels below on GitHub, using your GitHub CLI login.

| File | What it's for |
| --- | --- |
| `.github/ISSUE_TEMPLATE/bounty.yml` | The task form: what's wrong, **Done when**, and **Files in scope** |
| `.github/PULL_REQUEST_TEMPLATE.md` | Asks for `Fixes #N` and `Payout: 0x…`, the two lines the payout depends on, plus evidence that it works |
| `.github/labels.yml` | The labels that show where a task is |
| `CONTRIBUTING.md` | The rules for people: proposals, claims, scope |
| `AGENTS.md` | The same rules in the short, literal form coding agents follow |

## The three ideas behind the files

**"Done when" is a command.** A good task says exactly what will show it's finished, so nobody argues about it later:

```markdown
### Done when
`npm test -- sandbox` passes, and `npm run sandbox -- status` prints a line
starting with "Escrow contract".

### Files in scope
server/scripts/sandbox.ts
```

The bot checks every pull request against this: it lists the linked tasks and flags files changed outside the scope.

**Two lines in the pull request decide the payout.** `Fixes #12` links the work to the task, and `Payout: 0x…` names the wallet. Only the pull request author's own text counts; if someone else edits the description, the payout is held.

**Labels show where a task is.** You add `bounty`; the bot moves the issue through the rest, one at a time. After `npm run labels` they're on your repository:

<img src="../media/tutorial/github-labels.png" width="520" alt="The repository's labels page on GitHub, including bounty, funded, claimed, in-review, paid, refunded and needs-info">



| Label | Meaning |
| --- | --- |
| `bounty` | You want this paid for. The server only funds issues with this label. |
| `funded` | The reward is in escrow and the task is open |
| `claimed` | A contributor is working on it (the claim lasts 24 hours) |
| `in-review` | A pull request is open for it |
| `paid` | Merged and paid |
| `refunded` | Closed without a merge; the sponsor got the money back |
| `needs-info` | The task isn't clear enough to work on yet; it can't be funded until you fix it |

Next: [go live on Arc testnet](03-go-live.md).
