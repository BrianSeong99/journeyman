import type { Bounty, Info, LedgerEvent } from "./api";

/**
 * A scripted replay of one full run, for showing the board without a server
 * (VITE_DEMO=1). Same shapes the real API returns; addresses and hashes are made up.
 */
export const demoInfo: Info = { network: "eip155:5042002", explorerUrl: "https://explorer.testnet.arc.io", settler: "circle", bountyLabel: "bounty" };

const REPO = "journeyman-demo/calculator";
const FUNDER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const WORKER = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const hash = (n: number) => `0x${n.toString(16).padStart(4, "0")}${"a3f19c07d2e84b56".repeat(4).slice(4)}`;
const id = (issue: number) => `0x${String(issue).padStart(64, "0")}`;

const JOBS = [
  { issue: 12, title: "divide() returns Infinity instead of throwing on zero", amount: "10", pr: 31 },
  { issue: 13, title: "parse() drops the sign on negative decimals", amount: "6", pr: 32 },
  { issue: 14, title: "Flaky rounding test on sqrt()", amount: "4" },
];

type Step = { wait: number; apply: (b: Map<string, Bounty>) => { kind: string; message: string; bountyId: string; tx?: string } };

const patch = (b: Map<string, Bounty>, issue: number, fields: Partial<Bounty>) => b.set(id(issue), { ...b.get(id(issue))!, ...fields, updatedAt: Date.now() });

const steps: Step[] = [
  ...JOBS.map((j, i): Step => ({
    wait: i === 0 ? 1200 : 700,
    apply: (b) => {
      b.set(id(j.issue), { bountyId: id(j.issue), repo: REPO, issue: j.issue, title: j.title, issueUrl: "#", status: "open", updatedAt: Date.now() });
      return { kind: "opened", message: `${REPO}#${j.issue} is open for funding`, bountyId: id(j.issue) };
    },
  })),
  ...JOBS.map((j, i): Step => ({
    wait: i === 0 ? 2200 : 1100,
    apply: (b) => {
      patch(b, j.issue, { status: "funded", amount: j.amount, funder: FUNDER, fundTx: hash(100 + j.issue) });
      return { kind: "funded", message: `${REPO}#${j.issue} funded with ${j.amount} USDC`, bountyId: id(j.issue), tx: hash(100 + j.issue) };
    },
  })),
  ...JOBS.filter((j) => j.pr).map((j): Step => ({
    wait: 2200,
    apply: (b) => {
      patch(b, j.issue, { status: "in_review", pr: j.pr, prUrl: "#", worker: WORKER });
      return { kind: "in_review", message: `${REPO}#${j.issue}: pull request #${j.pr} by worker-agent`, bountyId: id(j.issue) };
    },
  })),
  ...JOBS.filter((j) => j.pr).flatMap((j): Step[] => [
    { wait: 2400, apply: () => ({ kind: "release_signed", message: `${REPO}#${j.issue}: release signed for ${WORKER}`, bountyId: id(j.issue) }) },
    {
      wait: 900,
      apply: (b) => {
        patch(b, j.issue, { status: "released", payoutTx: hash(200 + j.issue) });
        return { kind: "released", message: `${REPO}#${j.issue}: ${j.amount} USDC paid to ${WORKER}`, bountyId: id(j.issue), tx: hash(200 + j.issue) };
      },
    },
  ]),
  {
    wait: 2600,
    apply: (b) => {
      patch(b, 14, { status: "refunded", payoutTx: hash(314) });
      return { kind: "refunded", message: `${REPO}#14: bounty returned to ${FUNDER}`, bountyId: id(14), tx: hash(314) };
    },
  },
];

/** Plays the script, then starts over. Returns a stop function. */
export function playDemo(onChange: (bounties: Bounty[], events: LedgerEvent[]) => void) {
  let timer: ReturnType<typeof setTimeout>;
  let eventId = 1;
  let bounties = new Map<string, Bounty>();
  let events: LedgerEvent[] = [];
  let i = 0;

  const tick = () => {
    if (i >= steps.length) {
      timer = setTimeout(() => {
        bounties = new Map();
        events = [];
        i = 0;
        onChange([], []);
        tick();
      }, 6000);
      return;
    }
    const step = steps[i++]!;
    timer = setTimeout(() => {
      const e = step.apply(bounties);
      events = [...events, { id: eventId++, at: Date.now(), ...e }];
      onChange([...bounties.values()], events);
      tick();
    }, step.wait);
  };
  tick();
  return () => clearTimeout(timer);
}
