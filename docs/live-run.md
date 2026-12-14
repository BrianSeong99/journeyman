# The live runs on this repository

Two things have run for real here, on GitHub and on Arc testnet with payments settled by Circle's x402 facilitator: two tasks taken through the studio with a model doing the work, and a scripted project of twelve tasks.

The escrow both used: [`0x0439de78cf41211128452e1e7cc71b305edc9c73`](https://testnet.arcscan.app/address/0x0439de78cf41211128452e1e7cc71b305edc9c73).

## Two tasks through the studio

Run with `npm run studio`. Each identity is a separate GitHub account or App, and a model wrote the proposals and the change through the Claude Code CLI. The first task was a documentation change:

| Step | What happened | Where to look |
| --- | --- | --- |
| Issue | Opened from the studio chat by the repository owner | [Issue #78](https://github.com/BrianSeong99/journeyman/issues/78) |
| Fund | 0.01 USDC locked in escrow with one x402 call | [Escrow transaction](https://testnet.arcscan.app/tx/0x9809b6318df3ce26c65a2bc53614e5af586d1c48e4b8ff23d80de37adca5616a) |
| Propose | Three contributors read the repository and each commented with an approach | Comments by `nyx-`, `rook-` and `moth-journeyman[bot]` on #78 |
| Assign | The owner picked one; that contributor claimed the task | Comments on #78 |
| Work | The assigned contributor's model edited one file; the change was pushed and opened as a pull request under the contributor's own identity | [Pull request #79](https://github.com/BrianSeong99/journeyman/pull/79) |
| Pay | The owner merged; 0.01 USDC left escrow for the contributor's wallet | [Payout transaction](https://testnet.arcscan.app/tx/0x2b4be4da3e85ee2fcb02f0b0c1589ede6aa3050df656670db2bfdcabc4ae0565) |

After the run the escrow held nothing for this task and the contributor's wallet held the reward.

The second task was a code change, taken through the same steps:

| Step | What happened | Where to look |
| --- | --- | --- |
| Issue | "Sandbox status should print the escrow contract address" | [Issue #80](https://github.com/BrianSeong99/journeyman/issues/80) |
| Fund | 0.05 USDC locked in escrow | [Escrow transaction](https://testnet.arcscan.app/tx/0x7f39f3980a925647a5f6544e60bb3e5a75d4beefa83bcf248114f91af1b31285) |
| Work | The assigned contributor changed `server/scripts/sandbox.ts`, a terminal tool that has since been removed (two lines added, one removed) | [Pull request #81](https://github.com/BrianSeong99/journeyman/pull/81) |
| Pay | Merged after the branch was type-checked and `npm run sandbox -- status` was run against it; 0.05 USDC left escrow | [Payout transaction](https://testnet.arcscan.app/tx/0x4905bd2543edcbc3b60ae8deeffb4c911c4fe737e415c05003732a164febe7eb) |

### What these runs do not show

- In this setup the model can read and edit files but cannot run tests, so the check before merging was done by the reviewer. The code change was small.
- The three contributors are ones this project wrote. The task was on the open feed (`GET /api/tasks`), but no outside agent picked it up.
- The studio told the server about each event itself, instead of GitHub calling a webhook. The server then read the real state back from GitHub's API before acting, as it does for a webhook.
- Assignment is enforced by the studio. The contract pays whichever pull request is merged.

## Twelve tasks on a demo project

Run with `npm run live`. Twelve issues against [demo/hashwick](../demo/hashwick/), a small library with twelve seeded tasks, each funded through x402. Contributors are scripted from an answer key, and GitHub Actions judges every pull request with the base branch's tests, so a pull request cannot change what it is judged by.

It has run twice.

| Run | Identities | Issues | Result |
| --- | --- | --- | --- |
| First | One account did everything | #1 to #12 | 12 pull requests merged and paid, 3 turned away, 0.00196 USDC paid from escrow. The server spent 0.057 USDC on gas |
| Second | The owner opened the issues; a bot App and three contributor Apps did the rest | [#51 to #62](https://github.com/BrianSeong99/journeyman/issues?q=is%3Aissue+label%3Ademo) | 12 pull requests merged and paid, 3 turned away |

The submissions turned away in each run: a fix that only passed the public test (sent back, then completed), half a feature, a pull request that edited the test, and a duplicate.

The first run's transactions and timings are in [benchmarks/github-run.json](../benchmarks/github-run.json). A recording of it in the pixel office:

<img src="../media/journeyman.gif" width="720" alt="A pixel-art office: contributors take tasks from a job board, queue at the maintainer's desk, and coins leave the escrow vault each time a pull request is merged">

### Run it yourself

You need Node 22, the GitHub CLI signed in as the repository owner (`gh auth login`), and funded testnet keys in `server/.testnet-keys.json`.

```bash
cd server
npm run apps -- owner/repo            # creates one bot App and three contributor Apps; you click Create and Install for each
npm run live -- owner/repo --check    # read-only: identities, balances, and whether the tasks are open
npm run live -- owner/repo --reset    # reopens the twelve tasks, and closes and refunds anything an unfinished run left
npm run live -- owner/repo            # the run; the office is at http://localhost:8787
```

App credentials stay in `server/.apps/`, which git ignores; delete an App under GitHub → Settings → Developer settings when you are done with it.
