# 6. Prepare your repository

From here on you work on a repository of your own. Before money is involved, it needs the things that let a stranger finish a task without asking you anything: a task form, a pull request template, labels, and written rules.

## Prompt

```text
I want to open my repository at <path to your repo> (GitHub: <owner/repo>)
to paid outside contributors using Journeyman. From this repository, run
`npm run adopt -- <path to your repo>` and show me which files were added.
Read the added CONTRIBUTING.md and AGENTS.md and summarize the rules a
contributor must follow in six bullets. Do not commit or push anything; tell
me the commands and I'll run them. Then give me the command that creates the
labels on GitHub.
```

## Under the hood

```bash
npm run adopt -- /path/to/your/repo
```

Then, in your repository, review and publish the files yourself:

```bash
git add -A && git commit -m "Open tasks to paid contributors" && git push
```

And create the labels (needs the [GitHub CLI](https://cli.github.com), signed in):

```bash
GITHUB_TOKEN=$(gh auth token) npm run labels -- owner/repo
```

## You should see

```text
added    .github/ISSUE_TEMPLATE/bounty.yml
added    .github/PULL_REQUEST_TEMPLATE.md
added    .github/labels.yml
added    CONTRIBUTING.md
added    AGENTS.md
```

Files you already have are kept, not overwritten.

## What each file is for

| File | Who reads it | Why it matters |
| --- | --- | --- |
| `.github/ISSUE_TEMPLATE/bounty.yml` | You, when posting a task | Forces every task to state "Done when" as a command CI can run. A task that can't be checked can't be paid fairly. |
| `.github/PULL_REQUEST_TEMPLATE.md` | Contributors | Asks for `Fixes #N` and `Payout: 0x…`, the two lines the payout depends on. |
| `.github/labels.yml` | The bot | `funded`, `claimed`, `in-review`, `paid`, `refunded`: the task's state, visible in the issue list. |
| `CONTRIBUTING.md` | People | Claims, scope, what gets a pull request closed. |
| `AGENTS.md` | Coding agents | The same rules in the short, literal form agents follow well. |

Read `CONTRIBUTING.md` before you publish it. These are your house rules now; change what you disagree with.

## Check

On GitHub, **New issue** offers a "Bounty task" form, and the labels page lists `funded` and `paid`.

Next: [go live on Arc testnet](07-go-live-on-arc-testnet.md).
