import { describe, expect, it } from "vitest";
import { hashTypedData, keccak256, recoverAddress, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { linkedIssues, payoutWallet } from "../src/github.js";
import { bountyIdOf, toBaseUnits } from "../src/ids.js";
import { CircleFacilitatorSettler } from "../src/settle/circle.js";
import { signPayment } from "../src/client.js";
import type { PaymentRequirements } from "../src/x402.js";

describe("pull request parsing", () => {
  it("finds linked issues", () => {
    expect(linkedIssues("Fixes #12 and closes #3.\nresolved #7")).toEqual([12, 3, 7]);
    expect(linkedIssues("see #12, relates to #4")).toEqual([]);
  });
  it("finds the payout wallet", () => {
    const w = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
    expect(payoutWallet(`Fixes #1\n\nPayout: ${w}`)).toBe(w);
    expect(payoutWallet(`wallet = \`${w}\``)).toBe(w);
    expect(payoutWallet(`contract at ${w}`)).toBeNull();
  });
});

describe("ids and amounts", () => {
  it("uses 6 decimals for USDC", () => {
    expect(toBaseUnits("10")).toBe(10_000_000n);
    expect(toBaseUnits("0.001")).toBe(1000n);
  });
  it("derives a stable bounty id", () => {
    expect(bountyIdOf("octocat/hello", 12)).toBe(bountyIdOf("octocat/hello", 12));
    expect(bountyIdOf("octocat/hello", 12)).not.toBe(bountyIdOf("octocat/hello", 13));
  });
});

describe("Circle facilitator settler", () => {
  const seller = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
  const buyer = privateKeyToAccount("0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6");
  const req: PaymentRequirements = {
    scheme: "exact",
    network: "eip155:5042002",
    amount: "1000000",
    asset: "0x3600000000000000000000000000000000000000",
    payTo: seller.address,
    maxTimeoutSeconds: 12,
    extra: { name: "USDC", version: "2", assetTransferMethod: "eip3009" },
  };

  it("sends a seller proof signed by payTo and bound to the body", async () => {
    let seen: { url: string; headers: Record<string, string>; body: string } | undefined;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      seen = { url, headers: init.headers as Record<string, string>, body: init.body as string };
      return new Response(JSON.stringify({ success: true, payer: buyer.address, transaction: "0xabc", network: req.network, amount: req.amount }));
    }) as unknown as typeof fetch;

    const settler = new CircleFacilitatorSettler(seller, { baseUrl: "https://api.circle.com/v1/facilitator/x402", chainId: 5042002, fetch: fakeFetch });
    const result = await settler.settle(await signPayment(buyer, req), req);
    expect(result).toMatchObject({ success: true, transaction: "0xabc", payer: buyer.address });
    expect(seen!.url).toBe("https://api.circle.com/v1/facilitator/x402/settle");

    const envelope = JSON.parse(Buffer.from(seen!.headers["Facilitator-Seller-Proof"]!, "base64url").toString());
    expect(envelope).toMatchObject({ version: 1, network: req.network, payTo: seller.address });
    expect(envelope.expiresAt - envelope.issuedAt).toBe(300);

    const digest = hashTypedData({
      domain: { name: "Circle Facilitator Seller Request", version: "1", chainId: 5042002 },
      types: {
        SellerRequest: [
          { name: "purpose", type: "string" },
          { name: "method", type: "string" },
          { name: "bodyHash", type: "bytes32" },
          { name: "network", type: "string" },
          { name: "payTo", type: "address" },
          { name: "nonce", type: "bytes32" },
          { name: "issuedAt", type: "uint64" },
          { name: "expiresAt", type: "uint64" },
        ],
      },
      primaryType: "SellerRequest",
      message: { purpose: "settle", method: "POST", bodyHash: keccak256(toHex(seen!.body)), network: req.network, payTo: seller.address, nonce: envelope.nonce, issuedAt: BigInt(envelope.issuedAt), expiresAt: BigInt(envelope.expiresAt) },
    });
    expect(await recoverAddress({ hash: digest, signature: envelope.signature })).toBe(seller.address);
  });

  it("treats a pending settlement as not paid", async () => {
    const pending = (async () => new Response(JSON.stringify({ success: false, errorReason: "settlement_pending", transaction: "" }))) as unknown as typeof fetch;
    const settler = new CircleFacilitatorSettler(seller, { baseUrl: "https://x", chainId: 5042002, fetch: pending });
    expect(await settler.settle(await signPayment(buyer, req), req)).toMatchObject({ success: false, errorReason: "settlement_pending" });
  });
});
