import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { payFetch, signPayment } from "../src/client.js";
import { bountyIdOf } from "../src/ids.js";
import { Store } from "../src/store.js";
import { b64decode, b64encode, HEADER_REQUIRED, HEADER_SIGNATURE, type PaymentRequirements } from "../src/x402.js";
import { setup, startAnvil } from "./helpers.js";

const REPO = "octocat/edge";
const PORT = 8572;
const URL = "http://journeyman.local/fund";
const json = { "content-type": "application/json" };
const init = (issue: number, amount = "2", extra: Record<string, unknown> = {}) => ({ method: "POST", headers: json, body: JSON.stringify({ repo: REPO, issue, amount, ...extra }) });
const merged = (pr: number) => ({ action: "closed", repository: { full_name: REPO }, pull_request: { number: pr, merged: true } });

let anvil: ChildProcess;
let t: Awaited<ReturnType<typeof setup>>;
const dataFile = join(mkdtempSync(join(tmpdir(), "journeyman-")), "store.json");

const quote = async (issue: number, amount = "2") => {
  const res = await t.app.request("/fund", init(issue, amount));
  return (b64decode(res.headers.get(HEADER_REQUIRED)!) as { accepts: PaymentRequirements[] }).accepts[0]!;
};
const pay = (issue: number, amount = "2") => payFetch(URL, init(issue, amount), t.accounts.requester, { maxAmount: 50_000_000n, fetch: t.appFetch });
const status = async (issue: number) => (await t.escrow.read(bountyIdOf(REPO, issue))).status;

beforeAll(async () => {
  anvil = await startAnvil(PORT);
  t = await setup(PORT, { dataFile });
  for (let n = 1; n <= 12; n++) t.github.addIssue(REPO, { number: n, title: `Edge case ${n}`, labels: ["bounty"] });
}, 30_000);
afterAll(() => anvil?.kill());

describe("bad requests", () => {
  it("rejects a body that is not a funding request", async () => {
    expect((await t.app.request("/fund", { method: "POST", headers: json, body: "{}" })).status).toBe(400);
    expect((await t.app.request("/fund", { method: "POST", headers: json, body: "not json" })).status).toBe(400);
    expect((await t.app.request("/fund", init(1, "-5"))).status).toBe(400);
    expect((await t.app.request("/fund", init(1, "abc"))).status).toBe(400);
  });

  it("rejects amounts that are not plain decimals with at most 6 places", async () => {
    for (const amount of ["1e3", "0x10", " 5", "5 ", "10.1234567", 0.1 + 0.2, "Infinity", "", "1,5"]) {
      expect((await t.app.request("/fund", init(1, amount as string))).status, String(amount)).toBe(400);
    }
    expect((await t.app.request("/fund", init(1, "0.00001"))).status).toBe(402);
    // One base unit is below the 0.00001 USDC task unit.
    expect((await t.app.request("/fund", init(1, "0.000001"))).status).toBe(422);
  });

  it("rejects a deadline shorter than an hour before taking any money", async () => {
    const before = await t.balanceOf(t.accounts.requester.address);
    const res = await payFetch(URL, init(1, "2", { deadlineHours: 0.0001 }), t.accounts.requester, { maxAmount: 50_000_000n, fetch: t.appFetch });
    expect(res.status).toBe(400);
    expect(await t.balanceOf(t.accounts.requester.address)).toBe(before);
  });

  it("treats Owner/Repo and owner/repo as the same repository", async () => {
    expect(bountyIdOf("Octocat/Edge", 12)).toBe(bountyIdOf("octocat/edge", 12));
    const upper = { method: "POST", headers: json, body: JSON.stringify({ repo: "Octocat/Edge", issue: 12, amount: "1" }) };
    expect((await payFetch(URL, upper, t.accounts.requester, { maxAmount: 50_000_000n, fetch: t.appFetch })).status).toBe(200);
    expect((await pay(12, "1")).status).toBe(409); // same issue, lowercase: already funded
    t.github.addPull(REPO, { number: 120, body: `Fixes #12\nPayout: ${t.accounts.worker.address}`, merged: true });
    await t.webhook("pull_request", { action: "closed", repository: { full_name: "Octocat/Edge" }, pull_request: { number: 120, merged: true } });
    expect(await status(12)).toBe("released");
  });

  it("answers 402 again for a payment header that is garbage", async () => {
    const res = await t.app.request("/fund", { ...init(1), headers: { ...json, [HEADER_SIGNATURE]: "!!not-base64-json!!" } });
    expect(res.status).toBe(402);
    expect(await status(1)).toBe("none");
  });

  it("rejects a webhook with no signature at all", async () => {
    const res = await t.app.request("/webhooks/github", { method: "POST", headers: { ...json, "x-github-event": "pull_request" }, body: JSON.stringify(merged(1)) });
    expect(res.status).toBe(401);
  });
});

describe("payments that must not go through", () => {
  it("rejects an authorization that has already expired", async () => {
    const req = await quote(1);
    const payment = await signPayment(t.accounts.requester, { ...req, maxTimeoutSeconds: -60 });
    const res = await t.app.request("/fund", { ...init(1), headers: { ...json, [HEADER_SIGNATURE]: b64encode({ ...payment, accepted: req }) } });
    expect(res.status).toBe(402);
    expect(await status(1)).toBe("none");
  });

  it("rejects a payment made out to someone other than the server", async () => {
    const req = await quote(1);
    const payment = await signPayment(t.accounts.requester, { ...req, payTo: t.accounts.worker.address });
    const res = await t.app.request("/fund", { ...init(1), headers: { ...json, [HEADER_SIGNATURE]: b64encode(payment) } });
    expect(res.status).toBe(402);
  });

  it("rejects a payment whose signature was made by a different key than `from`", async () => {
    const req = await quote(1);
    const forged = await signPayment(t.accounts.worker, req);
    forged.payload.authorization.from = t.accounts.requester.address;
    const before = await t.balanceOf(t.accounts.requester.address);
    const res = await t.app.request("/fund", { ...init(1), headers: { ...json, [HEADER_SIGNATURE]: b64encode(forged) } });
    expect(res.status).toBe(402);
    expect(await t.balanceOf(t.accounts.requester.address)).toBe(before);
  });

  it("cannot reuse one signed payment to fund a second issue", async () => {
    const req = await quote(2);
    const payment = b64encode(await signPayment(t.accounts.requester, req));
    const first = await t.app.request("/fund", { ...init(2), headers: { ...json, [HEADER_SIGNATURE]: payment } });
    expect(first.status).toBe(200);
    const before = await t.balanceOf(t.accounts.requester.address);
    const second = await t.app.request("/fund", { ...init(3), headers: { ...json, [HEADER_SIGNATURE]: payment } });
    expect(second.status).toBe(402);
    expect(await status(3)).toBe("none");
    expect(await t.balanceOf(t.accounts.requester.address)).toBe(before);
  });

  it("takes only one payment when two arrive for the same issue at once", async () => {
    const before = await t.balanceOf(t.accounts.requester.address);
    const results = await Promise.all([pay(4), pay(4)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(before - (await t.balanceOf(t.accounts.requester.address))).toBe(2_000_000n);
  });
});

describe("when locking the bounty fails after the payment settled", () => {
  it("sends the payment straight back to the payer", async () => {
    const spy = vi.spyOn(t.escrow, "fund").mockRejectedValueOnce(new Error("rpc down"));
    const before = await t.balanceOf(t.accounts.requester.address);
    const res = await pay(5);
    spy.mockRestore();
    expect(res.status).toBe(409);
    expect(await t.balanceOf(t.accounts.requester.address)).toBe(before);
    expect(await t.balanceOf(t.accounts.server.address)).toBe(0n);
    expect(await status(5)).toBe("none");
    // and the issue can still be funded afterwards
    expect((await pay(5)).status).toBe(200);
  });
});

describe("webhook edge cases", () => {
  it("pays once when GitHub delivers the same merge twice", async () => {
    await pay(6, "3");
    t.github.addPull(REPO, { number: 60, body: `Fixes #6\nPayout: ${t.accounts.worker.address}`, merged: true });
    const before = await t.balanceOf(t.accounts.worker.address);
    await t.webhook("pull_request", merged(60));
    const again = await t.webhook("pull_request", merged(60));
    expect(again.status).toBe(200);
    expect((await t.balanceOf(t.accounts.worker.address)) - before).toBe(3_000_000n);
  });

  it("does not refund when the paid issue is then closed", async () => {
    const before = await t.balanceOf(t.accounts.requester.address);
    const res = await t.webhook("issues", { action: "closed", repository: { full_name: REPO }, issue: { number: 6, state_reason: null } });
    expect(((await res.json()) as { refundTx: string | null }).refundTx).toBeNull();
    expect(await t.balanceOf(t.accounts.requester.address)).toBe(before);
  });

  it("keeps the money in escrow when the merged pull request names no wallet", async () => {
    await pay(7);
    t.github.addPull(REPO, { number: 70, body: "Fixes #7", merged: true });
    await t.webhook("pull_request", merged(70));
    expect(await status(7)).toBe("funded");
    expect(t.github.comments.at(-1)?.body).toContain("No payout wallet");
  });

  it("ignores a merged pull request that links an issue with no bounty", async () => {
    t.github.addPull(REPO, { number: 80, body: `Fixes #8\nPayout: ${t.accounts.worker.address}`, merged: true });
    const res = await t.webhook("pull_request", merged(80));
    expect(((await res.json()) as { released: unknown[] }).released).toEqual([]);
  });

  it("pays every funded issue a single pull request closes", async () => {
    await pay(9, "1");
    await pay(10, "1");
    t.github.addPull(REPO, { number: 90, body: `Fixes #9, closes #10\nPayout: ${t.accounts.worker.address}`, merged: true });
    const before = await t.balanceOf(t.accounts.worker.address);
    await t.webhook("pull_request", merged(90));
    expect((await t.balanceOf(t.accounts.worker.address)) - before).toBe(2_000_000n);
  });

  it("a release signature for one bounty cannot be used on another", async () => {
    await pay(11, "4");
    const sig = await t.attester.signRelease(bountyIdOf(REPO, 9), t.accounts.worker.address, 90);
    await expect(t.escrow.release(bountyIdOf(REPO, 11), t.accounts.worker.address, 90, sig)).rejects.toThrow();
    expect(await status(11)).toBe("funded");
  });

  it("posts funding instructions once when an issue is labelled", async () => {
    t.github.addIssue(REPO, { number: 30, labels: ["bounty"] });
    const labeled = { action: "labeled", repository: { full_name: REPO }, issue: { number: 30 }, label: { name: "bounty" } };
    await t.webhook("issues", labeled);
    await t.webhook("issues", labeled);
    expect(t.github.comments.filter((c) => c.number === 30)).toHaveLength(1);
    expect(t.store.get(bountyIdOf(REPO, 30))?.status).toBe("open");
  });

  it("ignores events it has no use for", async () => {
    const res = await t.webhook("star", { action: "created", repository: { full_name: REPO } });
    expect(res.status).toBe(200);
  });
});

describe("restart", () => {
  it("keeps bounties and the ledger across a server restart", () => {
    const reloaded = new Store(dataFile);
    expect(reloaded.get(bountyIdOf(REPO, 6))?.status).toBe("released");
    expect(reloaded.list().length).toBe(t.store.list().length);
    expect(reloaded.recentEvents().length).toBeGreaterThan(5);
    expect(JSON.parse(readFileSync(dataFile, "utf8")).bounties.length).toBeGreaterThan(5);
  });
  it("an agent that is a bot account can claim; the server's own comments are never read as commands", async () => {
    t.github.addIssue(REPO, { number: 77, labels: ["bounty"] });
    await t.webhook("issues", { action: "labeled", repository: { full_name: REPO }, issue: { number: 77 }, label: { name: "bounty" } });
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo: REPO, issue: 77, amount: "1" }) };
    expect((await payFetch("http://journeyman.local/fund", init, t.accounts.requester, { maxAmount: 10_000_000n, fetch: t.appFetch })).status).toBe(200);
    const comment = (login: string, type: string, body: string) => t.webhook("issue_comment", { action: "created", repository: { full_name: REPO }, issue: { number: 77 }, comment: { body, user: { login, type } } });
    const own = await comment("journeyman-escrow[bot]", "Bot", "/claim\n\n<!-- journeyman:claim -->");
    expect(await own.json()).toMatchObject({ ignored: "issue_comment.created" });
    const agent = await comment("nyx-journeyman[bot]", "Bot", "/claim");
    expect(await agent.json()).toMatchObject({ handled: "comment", result: "claimed" });
  });
});
