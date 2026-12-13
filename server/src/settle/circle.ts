import { keccak256, toHex, type LocalAccount } from "viem";
import { randomBytes } from "node:crypto";
import type { Settler, SettleResult } from "./types.js";
import { X402_VERSION, type PaymentPayload, type PaymentRequirements } from "../x402.js";

/**
 * Circle Facilitator Service, `exact` scheme.
 * Docs: https://developers.circle.com/facilitator-service/quickstart
 *
 * Every request carries a Facilitator-Seller-Proof header: an EIP-712
 * signature by the key that controls `payTo`, bound to the exact request body.
 * That is why `payTo` is the server's wallet and not the escrow contract.
 */
export class CircleFacilitatorSettler implements Settler {
  readonly name = "circle";
  constructor(
    private readonly seller: LocalAccount,
    private readonly opts: { baseUrl: string; chainId: number; apiKey?: string; fetch?: typeof fetch },
  ) {}

  async settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResult> {
    const body = JSON.stringify({
      x402Version: X402_VERSION,
      paymentPayload: payload,
      paymentRequirements: {
        scheme: requirements.scheme,
        network: requirements.network,
        amount: requirements.amount,
        asset: requirements.asset,
        payTo: requirements.payTo,
        maxTimeoutSeconds: requirements.maxTimeoutSeconds,
        extra: { name: requirements.extra.name, version: requirements.extra.version },
      },
    });

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Facilitator-Seller-Proof": await this.sellerProof("settle", "POST", body, requirements.network),
    };
    if (this.opts.apiKey) headers.Authorization = `Bearer ${this.opts.apiKey}`;

    const doFetch = this.opts.fetch ?? fetch;
    const res = await doFetch(`${this.opts.baseUrl.replace(/\/$/, "")}/settle`, { method: "POST", headers, body });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return { success: false, errorReason: String(json.errorReason ?? json.message ?? `http_${res.status}`) };
    }
    // A pending settlement comes back as HTTP 200 with success:false. Never fund on it.
    if (json.success !== true || typeof json.transaction !== "string" || json.transaction === "") {
      return { success: false, errorReason: String(json.errorReason ?? "settlement_not_confirmed") };
    }
    return {
      success: true,
      transaction: json.transaction as `0x${string}`,
      payer: (json.payer as `0x${string}` | undefined) ?? payload.payload.authorization.from,
    };
  }

  /** base64url(JSON envelope) with an EIP-712 SellerRequest signature. Valid for 5 minutes. */
  async sellerProof(purpose: "verify" | "settle" | "status", method: string, rawBody: string, network: string) {
    const nonce = toHex(randomBytes(32));
    const issuedAt = Math.floor(Date.now() / 1000);
    const expiresAt = issuedAt + 300;
    const signature = await this.seller.signTypedData({
      domain: { name: "Circle Facilitator Seller Request", version: "1", chainId: this.opts.chainId },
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
      message: {
        purpose,
        method: method.toUpperCase(),
        bodyHash: keccak256(toHex(rawBody)),
        network,
        payTo: this.seller.address,
        nonce,
        issuedAt: BigInt(issuedAt),
        expiresAt: BigInt(expiresAt),
      },
    });
    const envelope = { version: 1, signature, network, payTo: this.seller.address, nonce, issuedAt, expiresAt };
    return Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
  }
}
