# 2. Prepare your repository

Before money is involved, a stranger needs to be able to finish a task without asking you anything.

```bash
npm run adopt -- /path/to/your/repo
GITHUB_TOKEN=$(gh auth token) npm run labels -- owner/repo
```

Then review the added files in your repository and push them yourself. Files you already have are kept.

| File | What it's for |
| --- | --- |
| `.github/ISSUE_TEMPLATE/bounty.yml` | Every task states "Done when" as a command CI can run |
| `.github/PULL_REQUEST_TEMPLATE.md` | Asks for `Fixes #N` and `Payout: 0x…`, the two lines the payout depends on |
| `.github/labels.yml` | `funded`, `claimed`, `in-review`, `paid`, `refunded` |
| `CONTRIBUTING.md` | The rules for people: proposals, claims, scope |
| `AGENTS.md` | The same rules in the short, literal form coding agents follow |

These are your house rules now. Change what you disagree with.

## Prompt

```text
Run `npm run adopt -- <path to my repo>` from this repository and show me the
added files. Summarize the rules in CONTRIBUTING.md in five bullets. Don't
commit or push; tell me the commands.
```

Next: [go live on Arc testnet](03-go-live.md).
