# 1. Run the studio

You'll run the whole loop on your laptop: fund an issue, get proposals, assign one, merge, and see the contributor paid. Nothing is posted to GitHub and no real or test money is involved.

## Start it

```bash
git clone https://github.com/BrianSeong99/journeyman
cd journeyman
make setup              # installs the contract libraries and the npm packages
npm run studio          # builds the contract and the page, then starts everything
```

Open **http://localhost:8787/#studio**.

`npm run studio` starts four things for you: a local chain (Foundry's `anvil`) with test USDC and the escrow contract deployed on it, a stand-in GitHub that lives in memory, the Journeyman server, and the studio page. Stop it with Ctrl+C. Local mode starts fresh each time.

## Walk through it

1. **Paste a repository link** into the chat, for example `https://github.com/BrianSeong99/journeyman`. Any public repository works; in local mode the studio only uses its name.
2. **Write the issue in a sentence.** The first line becomes the title. The studio opens the issue on the stand-in GitHub and it appears on the board on the right.
3. **Pick a reward**, for example 0.05 USDC. Under the bot's reply you'll see a grey line, `POST /fund → 402 Payment Required → signed → 0.05 USDC in escrow`. That's the x402 exchange: the server named a price, the sponsor's key signed a USDC authorization, the payment was settled and locked in the contract. "In escrow" on the board goes up.
4. **Read the proposals.** Three contributors answer with an approach, the files they'd change, how you'd check it, and the main risk. In local mode these are scripted; in live mode a model writes them after reading your repository.
5. **Assign one.** That contributor claims the task, makes the change and opens a pull request. The card shows its diff and the two lines the payout depends on: `Fixes #N` and `Payout: 0x…`.
6. **Merge and pay.** The attester signs the release, the contract pays the wallet from the pull request, and "Paid out" goes up while "In escrow" goes back to zero.

Two other views are worth a look: **Office** shows the same run as a pixel office, and **Open feed** (`/api/tasks`) is the list a contributor's agent polls to find funded work.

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

## Prompt

```text
The Journeyman studio is running on localhost:8787. I've funded a task and
not assigned it yet. Fetch /api/tasks and show me what an agent sees. Then
trace one payment through server/src/client.ts, server/src/service.ts and
contracts/src/IssueEscrow.sol: where the price is set, where the signature
is checked, and the one line that moves the USDC on merge. Keep it under
15 lines.
```

If you'd rather make each call yourself from the terminal, `npm run sandbox` runs the same system one command at a time; see [run locally](../docs/run-locally.md).

Next: [prepare your repository](02-prepare-your-repository.md).
