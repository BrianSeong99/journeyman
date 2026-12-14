# 1. Run the studio

You'll run the whole loop on your laptop: fund an issue, get proposals, assign one, merge, and see the contributor paid. Nothing is posted to GitHub and no real or test money is involved.

## Do it with a coding agent

Paste this into Claude Code, Codex, Cursor or any agent that can run commands:

```text
Set up and run the Journeyman studio for me.

1. Clone https://github.com/BrianSeong99/journeyman and cd into it.
2. Check that Node is version 22 or later and that Foundry's `forge` and
   `anvil` are installed. If Foundry is missing, install it with the
   official installer from https://getfoundry.sh and run `foundryup`.
   If Node is too old, stop and tell me.
3. Run `make setup`, then `npm test`. Both must pass; if not, show me the
   first error and stop.
4. Start `npm run studio` in the background and tell me to open
   http://localhost:8787/#studio.
5. While I click through it, read server/src/client.ts,
   server/src/service.ts and contracts/src/IssueEscrow.sol and explain in
   under 15 lines: where the price is set, where the payment signature is
   checked, and the one line that moves the USDC on merge.
```

## Or run the commands yourself

```bash
git clone https://github.com/BrianSeong99/journeyman
cd journeyman
make setup              # installs the contract libraries and the npm packages
npm run studio          # builds the contract and the page, then starts everything
```

Open **http://localhost:8787/#studio**.

`npm run studio` starts four things: a local chain (Foundry's `anvil`) with test USDC and the escrow contract deployed on it, a stand-in GitHub that lives in memory, the Journeyman server, and the studio page. Stop it with Ctrl+C. Local mode starts fresh each time.

## Walk through it

**1. Paste a repository link, then write the issue in a sentence.** Any public repository works; in local mode the studio only uses its name. The first line becomes the issue title, and the issue appears on the board, not funded yet. The studio asks for a reward.

<img src="../media/tutorial/studio-1-reward.png" width="820" alt="The studio after the issue is opened: the chat offers 0.01, 0.05 and 0.10 USDC, and the board shows the issue as Not funded">

**2. Pick a reward**, for example 0.05 USDC. Under the bot's reply is a grey line, `POST /fund → 402 Payment Required → signed → 0.05 USDC in escrow`. That's the x402 exchange: the server named a price, the sponsor's key signed a USDC authorization, the payment was settled and locked in the contract. "In escrow" goes up, and three contributors start writing proposals.

<img src="../media/tutorial/studio-2-funded.png" width="820" alt="After funding: the chat shows the x402 line, the board shows 0.05 USDC in escrow and three contributors writing proposals">

**3. Read the proposals.** Each contributor gives an approach, the files they'd change, how you'd check it, and the main risk. In local mode these are scripted; in live mode a model writes them after reading your repository.

<img src="../media/tutorial/studio-3-proposals.png" width="820" alt="Three proposal cards side by side, from nyx (smallest change), rook (test first) and moth (thorough), each with an Assign button">

**4. Assign one.** That contributor claims the task, makes the change and opens a pull request. The card shows the diff and a **Merge and pay** button.

<img src="../media/tutorial/studio-4-pull-request.png" width="820" alt="The assigned proposal is highlighted; below it a pull request card shows the changed file and a Merge and pay 0.05 USDC button">

**5. Merge and pay.** The attester signs the release, the contract pays the wallet from the pull request, "Paid out" goes up and "In escrow" goes back to zero. The task is marked Paid.

<img src="../media/tutorial/studio-5-paid.png" width="820" alt="After the merge: 0 USDC in escrow, 0.05 USDC paid out, the task marked Paid and assigned to rook">

The **Office** tab shows the same run as a pixel office, and **Open feed** (`/api/tasks`) is the list a contributor's agent polls to find funded work.

<img src="../media/tutorial/studio-6-office.png" width="820" alt="The Office view: a pixel office with the job board, the escrow safe and the contributors at their desks">

## What was real

| You saw | Underneath | Real or stand-in |
| --- | --- | --- |
| "Done, with one paid call" | `POST /fund` answered 402; the sponsor signed an EIP-3009 authorization; it was settled and `IssueEscrow.fund` locked the USDC | Real server, real contract, real x402 code. A local settler stands in for Circle's facilitator. |
| Proposals arriving | The task was listed on the open feed | Scripted proposals |
| "Merged and paid" | The attester signed `Release(bounty, wallet, pull request)`; `IssueEscrow.release` checked it and paid | Real signature check and transfer, on the local chain |

## If something goes wrong

- **`forge: command not found`**: install Foundry from https://getfoundry.sh, then run `make setup` again.
- **Port 8787 in use**: `PORT=8788 npm run studio`, and open that port instead.
- **The page looks stuck after a restart**: reload it. To start over without restarting, click "Clear the conversation" under the chat.

If you'd rather make each call yourself from the terminal, `npm run sandbox` runs the same system one command at a time; see [run locally](../docs/run-locally.md).

Next: [prepare your repository](02-prepare-your-repository.md).
