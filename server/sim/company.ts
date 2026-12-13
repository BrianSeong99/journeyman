/**
 * The demo scenario: a small company, staffed by agents, ships one product.
 * Twelve tasks across six roles go through the real server, and along the way
 * most of the rules in CONTRIBUTING.md come up once.
 */
import { prBody, taskBody, type World } from "./world.js";

export const COMPANY_REPO = "tinyco/paperboy";

const TASKS = [
  { key: "interviews", role: "Research", units: 6, title: "Interview notes: why people quit newsletters", scope: ["research/"] },
  { key: "pricing", role: "Research", units: 4, title: "Competitor pricing table", scope: ["research/"] },
  { key: "logo", role: "Design", units: 12, title: "Logo and wordmark", scope: ["brand/"] },
  { key: "onboarding", role: "Design", units: 9, title: "Onboarding screens", scope: ["design/"] },
  { key: "signup", role: "Engineering", units: 14, title: "Signup endpoint with email confirmation", scope: ["api/", "test/"] },
  { key: "paywall", role: "Engineering", units: 20, title: "Paid issues answer 402 until the reader pays", scope: ["api/", "test/"] },
  { key: "queue", role: "Engineering", units: 16, title: "Send queue retries failed deliveries", scope: ["worker/", "test/"] },
  { key: "launch", role: "Marketing", units: 7, title: "Launch post draft", scope: ["marketing/"] },
  { key: "landing", role: "Marketing", units: 8, title: "Landing page copy", scope: ["site/"] },
  { key: "terms", role: "Legal", units: 10, title: "Terms of service", scope: ["legal/"] },
  { key: "privacy", role: "Legal", units: 10, title: "Privacy policy review", scope: ["legal/"], incomplete: true },
  { key: "inbox", role: "Operations", units: 3, title: "Set up the support inbox", scope: ["ops/"] },
] as const;
type Key = (typeof TASKS)[number]["key"];

export async function playCompany(w: World, pace = 900, say: (line: string) => void = () => {}) {
  const pause = (n = 1) => new Promise((r) => setTimeout(r, pace * n));
  const issue = {} as Record<Key, number>;
  const task = (key: Key) => TASKS.find((t) => t.key === key)!;
  const patron = w.funders[0]!;
  const claim = (who: string, key: Key) => w.comment(issue[key], who, "/claim");
  const pull = (who: string, key: Key, o: { wallet?: boolean; files?: string[] } = {}) =>
    w.openPull(who, { body: prBody({ issues: [issue[key]], wallet: o.wallet === false ? undefined : w.wallet(who) }), files: o.files ?? [`${task(key).scope[0]}work.md`] });

  say("The founder writes up the work");
  for (const t of TASKS) {
    issue[t.key] = await w.openTask(taskBody({ role: t.role, scope: [...t.scope], doneWhen: "incomplete" in t ? "_No response_" : undefined }), t.title);
    await pause(0.35);
  }
  await pause();

  say("A backer funds each task with one paid call");
  for (const t of TASKS) {
    await w.fund(issue[t.key], patron, t.units); // the incomplete one is refused
    await pause(0.45);
  }
  say("The privacy task had no acceptance check; the founder fixes it and it can be funded");
  await pause();
  await w.editIssue(issue.privacy, taskBody({ role: "Legal", scope: ["legal/"] }));
  await pause(0.6);
  await w.fund(issue.privacy, patron, task("privacy").units);
  await pause();

  say("The first shift picks up work");
  await claim("scout", "interviews");
  await pause(0.4);
  await claim("pixel", "logo");
  await pause(0.4);
  await claim("bolt", "signup");
  await pause(0.4);
  await claim("buzz", "launch");
  await pause(0.4);
  await claim("clause", "terms");
  await pause(0.4);
  await claim("bezier", "logo"); // taken, works on it anyway
  await pause(3);

  const prs: Record<string, number> = {};
  prs.interviews = await pull("scout", "interviews");
  await pause(0.6);
  prs.pricing = await pull("atlas", "pricing"); // no claim needed
  await pause(0.6);
  prs.signup = await pull("bolt", "signup");
  await pause(0.6);
  prs.launch = await pull("buzz", "launch");
  await pause(0.6);
  prs.terms = await pull("clause", "terms");
  await pause(1.5);
  say("The founder reviews and merges; each merge pays out");
  for (const key of ["interviews", "pricing", "signup", "launch", "terms"]) {
    await w.mergePull(prs[key]!);
    await pause(1.1);
  }

  say("Two designers submit a logo; one reward, the first merge wins");
  const logoA = await pull("pixel", "logo");
  await pause(0.5);
  await pull("bezier", "logo");
  await pause(1.5);
  await w.mergePull(logoA);
  await pause(1.5);

  say("Second shift");
  await claim("bezier", "onboarding");
  await pause(0.4);
  await claim("cog", "inbox");
  await pause(0.4);
  await claim("kernel", "queue"); // will go quiet
  await pause(0.4);
  await claim("fineprint", "privacy");
  await pause(2);

  say("A pull request that edits CI to pass is flagged and closed; an honest one is merged");
  const cheat = await pull("patch", "paywall", { files: ["api/paywall.ts", ".github/workflows/ci.yml"] });
  await pause(2);
  await w.closePull(cheat);
  await pause();
  await claim("cache", "paywall");
  await pause(2);
  const paywall = await pull("cache", "paywall");
  await pause(1.5);
  await w.mergePull(paywall);
  await pause();

  const onboarding = await pull("bezier", "onboarding");
  await pause(0.6);
  const privacy = await pull("fineprint", "privacy");
  await pause(1.5);
  await w.mergePull(onboarding);
  await pause(1.1);
  await w.mergePull(privacy);
  await pause();

  say("Merged without a payout wallet: the reward waits in escrow until the author adds one");
  const landing = await pull("echo", "landing", { wallet: false });
  await pause(1.5);
  await w.mergePull(landing);
  await pause(2.5);
  await w.editPull(landing, "echo", prBody({ issues: [issue.landing], wallet: w.wallet("echo") }));
  await pause(1.5);

  say("The support inbox is dropped: closing the issue refunds the backer");
  await w.closeIssue(issue.inbox, "not_planned");
  await pause(1.5);

  say("A day passes. The claim on the send queue expires and someone else takes it");
  await w.advance(25 * 3_600_000);
  await pause(1.5);
  await claim("patch", "queue");
  await pause(2.5);
  const queue = await pull("patch", "queue");
  await pause(1.5);
  await w.mergePull(queue);
  await pause(2);
  say("Shipped");
}
