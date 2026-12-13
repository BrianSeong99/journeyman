# Try the studio

The studio is the fastest way to see the whole idea: describe what you want built, and it becomes funded tasks that contributors can pick up.

```bash
npm run studio          # then open http://localhost:8787/#studio
```

It runs on your laptop with no keys and no accounts. The server, the escrow contract and the x402 payments are the real code. GitHub is a stand-in, so nothing is posted to github.com.

## The flow

1. **Paste a repository.** A GitHub link, or pick one of the two built-in examples.
2. **Describe what you want.** A PRD, a feature list or a paragraph.
3. **Review the plan.** Milestones and tasks appear on the right. Click a task to see its goal, the command that decides it's done, and the files in scope.
4. **Post and fund all.** Each task is created with a paid call: the server answers `402`, the sponsor wallet signs a USDC authorization, and the reward is locked in escrow.
5. **Bring in demo contributors.** Scripted contributors claim tasks and open pull requests.
6. **Merge.** Each merge releases that task's reward from escrow to the contributor.

Use the **Board / Office** switch at the top right to watch the same project as a table or as the pixel office.

## Briefs to paste

Use any GitHub link for the repository, for example `https://github.com/you/notes`.

A command-line tool:

```text
- A CLI that adds a note with a timestamp
- Search notes by keyword
- Export all notes to Markdown
- Write a README with install steps
```

A small web service:

```text
A URL shortener. POST /links takes a long URL and returns a short code.
GET /:code redirects. Reject URLs that are not http or https.
Count the visits per code and expose them at GET /links/:code/stats.
Document the API with one curl example per endpoint.
```

A library:

```text
A TypeScript library that parses and formats money amounts without floats.
Parse "12.50 USDC" into base units. Format base units back with a chosen
number of decimals. Refuse amounts with too many decimal places.
Add property tests that parsing then formatting returns the input.
```

## How the plan is made

| Situation | What plans the brief |
| --- | --- |
| You picked a built-in example | A plan written by hand, with a "done when" command per task |
| `ANTHROPIC_API_KEY` is set | A model reads the brief and returns milestones and tasks |
| Neither | A plain split: one task per bullet or sentence. Good enough to try the flow, not a real plan |

To plan with a model:

```bash
ANTHROPIC_API_KEY=sk-ant-… npm run studio
```

The planner's instructions and its output format are in [server/studio/plan.ts](../../server/studio/plan.ts). The two examples are in [server/studio/examples.ts](../../server/studio/examples.ts); add your own there.

## Prompts for a coding agent

Start it and explain it:

```text
In this repository run `npm run studio` in the background and tell me the
URL. Then read server/scripts/studio.ts and explain what happens, step by
step, when I click "Post and fund all".
```

Add your own example project:

```text
Add a third example to server/studio/examples.ts for a project I describe:
<your idea>. Two milestones, three tasks each. Every task needs one command
in "doneWhen", a list of files in scope, a size and a reward between 0.01
and 0.20 USDC. Then restart the studio and confirm it appears as a button.
```

Change how tasks are planned:

```text
Open server/studio/plan.ts. The SYSTEM prompt tells the model how to break a
brief into tasks. Change it so every milestone ends with a Docs task, and
show me the diff.
```

## What this demo does not do

- It does not post to a real repository. For that, follow [steps 6 to 8 of the tutorial](../README.md).
- The contributors are scripted. They claim and open pull requests, but they don't write code.
- There is no bidding. A task goes to whoever's pull request you merge.
