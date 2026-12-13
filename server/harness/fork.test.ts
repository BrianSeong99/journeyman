/**
 * The whole flow on a local fork of Arc (same chain id, same USDC address, real chain state).
 *
 *   FORK=testnet npx vitest run --config harness/vitest.fork.config.ts
 *   FORK=mainnet npx vitest run --config harness/vitest.fork.config.ts
 *
 * Real USDC on Arc moves funds through a chain-level precompile that anvil does not
 * have, so inside the fork the EIP-3009 mock is placed at USDC's real address. The
 * first tests prove that swap is faithful: same EIP-712 domain separator as the real token.
 */
import type { ChildProcess } from "node:child_process";
import { createPublicClient, http, parseAbi } from "viem";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { usdcAbi } from "../src/abi.js";
import { payFetch } from "../src/client.js";
import { bountyIdOf } from "../src/ids.js";
import { setup, startAnvil } from "../test/helpers.js";

const NET = (process.env.FORK ?? "testnet") as "testnet" | "mainnet";
const CFG = { testnet: { rpc: "https://rpc.testnet.arc.io", chainId: 5042002, port: 8611 }, mainnet: { rpc: "https://rpc.mainnet.arc.io", chainId: 5042, port: 8612 } }[NET];
const USDC = "0x3600000000000000000000000000000000000000" as const;
const REPO = "journeyman-demo/fork";
const domainAbi = parseAbi(["function DOMAIN_SEPARATOR() view returns (bytes32)"]);

let anvil: ChildProcess;
let t: Awaited<ReturnType<typeof setup>>;
let realDomain: `0x${string}`;
let realUsdcMovesFundsInFork = true;

beforeAll(async () => {
  const live = createPublicClient({ transport: http(CFG.rpc) });
  realDomain = await live.readContract({ address: USDC, abi: domainAbi, functionName: "DOMAIN_SEPARATOR" });

  anvil = await startAnvil(CFG.port, CFG.rpc);
  // Before swapping anything: does the real token work inside the fork?
  const probe = createPublicClient({ transport: http(`http://127.0.0.1:${CFG.port}`) });
  await probe
    .simulateContract({ address: USDC, abi: usdcAbi, functionName: "transfer", args: ["0x000000000000000000000000000000000000dEaD", 1n], account: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" })
    .catch(() => (realUsdcMovesFundsInFork = false));

  t = await setup(CFG.port, { chainId: CFG.chainId, usdcAt: USDC });
  for (const n of [1, 2]) t.github.addIssue(REPO, { number: n, title: `Fork issue ${n}`, labels: ["bounty"] });
}, 120_000);
afterAll(() => anvil?.kill());

describe(`fork of Arc ${NET}`, () => {
  it("runs on Arc's chain id", async () => {
    expect(await t.publicClient.getChainId()).toBe(CFG.chainId);
  });

  it("documents that real USDC cannot move funds inside an anvil fork", () => {
    expect(realUsdcMovesFundsInFork).toBe(false);
  });

  it("the stand-in token has the real token's EIP-712 domain", async () => {
    const forked = await t.publicClient.readContract({ address: USDC, abi: domainAbi, functionName: "DOMAIN_SEPARATOR" });
    expect(forked).toBe(realDomain);
  });

  it("funds through the 402 flow, then pays the worker on merge", async () => {
    const body = JSON.stringify({ repo: REPO, issue: 1, amount: "10" });
    const res = await payFetch("http://journeyman.local/fund", { method: "POST", headers: { "content-type": "application/json" }, body }, t.accounts.requester, { maxAmount: 20_000_000n, fetch: t.appFetch });
    expect(res.status).toBe(200);
    expect(await t.escrow.read(bountyIdOf(REPO, 1))).toMatchObject({ status: "funded", amount: 10_000_000n });

    const before = await t.balanceOf(t.accounts.worker.address);
    t.github.addPull(REPO, { number: 5, body: `Fixes #1\nPayout: ${t.accounts.worker.address}`, merged: true });
    await t.webhook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: { number: 5, merged: true } });
    expect((await t.balanceOf(t.accounts.worker.address)) - before).toBe(10_000_000n);
    expect((await t.escrow.read(bountyIdOf(REPO, 1))).status).toBe("released");
  });

  it("refunds when the issue is closed without a merge", async () => {
    const body = JSON.stringify({ repo: REPO, issue: 2, amount: "3" });
    await payFetch("http://journeyman.local/fund", { method: "POST", headers: { "content-type": "application/json" }, body }, t.accounts.requester, { maxAmount: 20_000_000n, fetch: t.appFetch });
    const before = await t.balanceOf(t.accounts.requester.address);
    await t.webhook("issues", { action: "closed", repository: { full_name: REPO }, issue: { number: 2, state_reason: "not_planned" } });
    expect((await t.balanceOf(t.accounts.requester.address)) - before).toBe(3_000_000n);
  });
});
