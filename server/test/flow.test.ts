import type { ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { payFetch, signPayment } from "../src/client.js";
import { bountyIdOf } from "../src/ids.js";
import { b64decode, b64encode, HEADER_REQUIRED, HEADER_RESPONSE, HEADER_SIGNATURE, type PaymentRequirements } from "../src/x402.js";
import { setup, startAnvil } from "./helpers.js";

const REPO = "octocat/hello";
const PORT = 8571;
const json = { "content-type": "application/json" };
const fundInit = (issue: number, amount = "10") => ({ method: "POST", headers: json, body: JSON.stringify({ repo: REPO, issue, amount }) });

let anvil: ChildProcess;
let t: Awaited<ReturnType<typeof setup>>;

beforeAll(async () => {
  anvil = await startAnvil(PORT);
  t = await setup(PORT);
  for (const n of [12, 13, 14, 15]) t.github.addIssue(REPO, { number: n, title: `Failing test ${n}`, labels: ["bounty"] });
  t.github.addIssue(REPO, { number: 99, title: "No label" });
}, 30_000);

afterAll(() => {
  anvil?.kill();
});

describe("funding through x402", () => {
  it("answers 402 with the price the requester named", async () => {
    const res = await t.app.request("/fund", fundInit(12));
    expect(res.status).toBe(402);
    const body = b64decode(res.headers.get(HEADER_REQUIRED)!) as { accepts: PaymentRequirements[] };
    expect(body.accepts[0]).toMatchObject({ scheme: "exact", network: "eip155:31337", amount: "10000000", payTo: t.accounts.server.address });
  });

  it("refuses issues without the bounty label, and unknown issues", async () => {
    expect((await t.app.request("/fund", fundInit(99))).status).toBe(409);
    expect((await t.app.request("/fund", fundInit(404))).status).toBe(404);
  });

  it("refuses amounts above the cap", async () => {
    expect((await t.app.request("/fund", fundInit(12, "5000"))).status).toBe(422);
  });

  it("rejects a payment signed for a different amount", async () => {
    const res = await t.app.request("/fund", fundInit(12));
    const { accepts } = b64decode(res.headers.get(HEADER_REQUIRED)!) as { accepts: PaymentRequirements[] };
    const cheap = await signPayment(t.accounts.requester, { ...accepts[0]!, amount: "1" });
    const paid = await t.app.request("/fund", { ...fundInit(12), headers: { ...json, [HEADER_SIGNATURE]: b64encode(cheap) } });
    expect(paid.status).toBe(402);
    expect((await t.escrow.read(bountyIdOf(REPO, 12))).status).toBe("none");
  });

  it("locks the reward in escrow once the requester pays", async () => {
    const before = await t.balanceOf(t.accounts.requester.address);
    const res = await payFetch("http://journeyman.local/fund", fundInit(12), t.accounts.requester, { maxAmount: 20_000_000n, fetch: t.appFetch });
    expect(res.status).toBe(200);
    expect(res.headers.get(HEADER_RESPONSE)).toBeTruthy();

    const onchain = await t.escrow.read(bountyIdOf(REPO, 12));
    expect(onchain).toMatchObject({ status: "funded", amount: 10_000_000n, funder: t.accounts.requester.address });
    expect(before - (await t.balanceOf(t.accounts.requester.address))).toBe(10_000_000n);
    expect(await t.balanceOf(t.accounts.server.address)).toBe(0n); // nothing left sitting with the server
    expect(await t.balanceOf(t.escrowAddress)).toBe(10_000_000n);

    expect(t.store.get(bountyIdOf(REPO, 12))?.status).toBe("funded");
    expect(t.github.comments.at(-1)?.body).toContain("Funded: 10 USDC");
  });

  it("does not let the same issue be funded twice", async () => {
    const res = await payFetch("http://journeyman.local/fund", fundInit(12), t.accounts.requester, { maxAmount: 20_000_000n, fetch: t.appFetch });
    expect(res.status).toBe(409);
  });

  it("the buyer client refuses a price above its cap", async () => {
    await expect(payFetch("http://journeyman.local/fund", fundInit(13), t.accounts.requester, { maxAmount: 1n, fetch: t.appFetch })).rejects.toThrow(/above the cap/);
  });
});

describe("payout on merge", () => {
  const worker = () => t.accounts.worker.address;

  it("rejects webhooks with a bad signature", async () => {
    const res = await t.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 34, merged: true } }, "wrong-secret");
    expect(res.status).toBe(401);
  });

  it("moves the bounty to review when a pull request links the issue", async () => {
    t.github.addPull(REPO, { number: 34, body: `Fixes #12\n\nPayout: ${worker()}` });
    await t.webhook("pull_request", { action: "opened", repository: { full_name: REPO }, pull_request: { number: 34 } });
    expect(t.store.get(bountyIdOf(REPO, 12))).toMatchObject({ status: "in_review", pr: 34, worker: worker() });
  });

  it("ignores a merge event when GitHub says the pull request is not merged", async () => {
    await t.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 34, merged: true } });
    expect((await t.escrow.read(bountyIdOf(REPO, 12))).status).toBe("funded");
  });

  it("releases the bounty to the worker when the pull request is merged", async () => {
    t.github.pulls.get(`${REPO}#34`)!.merged = true;
    const res = await t.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 34, merged: true } });
    expect(res.status).toBe(200);

    expect(await t.balanceOf(worker())).toBe(10_000_000n);
    expect((await t.escrow.read(bountyIdOf(REPO, 12))).status).toBe("released");
    expect(t.store.get(bountyIdOf(REPO, 12))?.status).toBe("released");
    expect(t.github.issues.get(`${REPO}#12`)?.state).toBe("closed");
    expect(t.github.comments.at(-1)?.body).toContain("Paid: 10 USDC");
  });

  it("holds the payout if someone other than the author edited the description", async () => {
    await payFetch("http://journeyman.local/fund", fundInit(13, "5"), t.accounts.requester, { maxAmount: 20_000_000n, fetch: t.appFetch });
    t.github.addPull(REPO, { number: 35, body: `Fixes #13\nPayout: ${t.accounts.deployer.address}`, merged: true, bodyEditor: "someone-else" });
    await t.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 35, merged: true } });
    expect((await t.escrow.read(bountyIdOf(REPO, 13))).status).toBe("funded");
    expect(t.github.comments.at(-1)?.body).toContain("on hold");
  });

  it("does not pay for a merge into a non-default branch", async () => {
    t.github.addPull(REPO, { number: 36, body: `Fixes #13\nPayout: ${worker()}`, merged: true, baseRef: "feature" });
    await t.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 36, merged: true } });
    expect((await t.escrow.read(bountyIdOf(REPO, 13))).status).toBe("funded");
  });
});

describe("refund", () => {
  it("returns the bounty when the issue is closed without a merge", async () => {
    const before = await t.balanceOf(t.accounts.requester.address);
    const res = await t.webhook("issues", { action: "closed", repository: { full_name: REPO }, issue: { number: 13, state_reason: "not_planned" } });
    expect(res.status).toBe(200);
    expect((await t.escrow.read(bountyIdOf(REPO, 13))).status).toBe("refunded");
    expect((await t.balanceOf(t.accounts.requester.address)) - before).toBe(5_000_000n);
    expect(t.store.get(bountyIdOf(REPO, 13))?.status).toBe("refunded");
  });
});

describe("worker claims with its own wallet", () => {
  it("posts the signature instead of submitting when AUTO_SUBMIT is off", async () => {
    const manual = await setup(PORT, { autoSubmit: false });
    manual.github.addIssue(REPO, { number: 20, labels: ["bounty"] });
    await payFetch("http://journeyman.local/fund", fundInit(20, "3"), manual.accounts.requester, { maxAmount: 20_000_000n, fetch: manual.appFetch });
    manual.github.addPull(REPO, { number: 40, body: `Closes #20\nWallet: ${manual.accounts.worker.address}`, merged: true });
    const res = await manual.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 40, merged: true } });
    const { released } = (await res.json()) as { released: { signature: `0x${string}` }[] };

    const id = bountyIdOf(REPO, 20);
    expect((await manual.escrow.read(id)).status).toBe("funded");

    // The worker submits the signed release itself and pays its own gas.
    const { makeClients, Escrow } = await import("../src/chain.js");
    const { publicClient, wallet } = makeClients(manual.chain, manual.accounts.worker, { pollingInterval: 50 });
    const asWorker = new Escrow(publicClient, wallet, manual.escrowAddress, manual.usdc);
    const before = await manual.balanceOf(manual.accounts.worker.address);
    await asWorker.release(id, manual.accounts.worker.address, 40, released[0]!.signature);
    expect((await manual.balanceOf(manual.accounts.worker.address)) - before).toBe(3_000_000n);
  });
});

describe("board API", () => {
  it("lists bounties and events", async () => {
    const bounties = (await (await t.app.request("/api/bounties")).json()) as { status: string }[];
    expect(bounties.map((b) => b.status).sort()).toEqual(["refunded", "released"]);
    const events = (await (await t.app.request("/api/events")).json()) as { kind: string }[];
    expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(["funded", "in_review", "release_signed", "released", "refunded"]));
  });
});
