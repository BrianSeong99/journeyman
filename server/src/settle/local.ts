import type { PublicClient, WalletClient } from "viem";
import { usdcAbi } from "../abi.js";
import { serial } from "../chain.js";
import type { Settler, SettleResult } from "./types.js";
import type { PaymentPayload, PaymentRequirements } from "../x402.js";

/**
 * Settles the `exact` payment by submitting the buyer's EIP-3009
 * authorization ourselves. No facilitator involved: used on anvil and as a
 * fallback on any chain where the server can pay gas.
 */
export class LocalSettler implements Settler {
  readonly name = "local";
  constructor(
    private readonly publicClient: PublicClient,
    private readonly wallet: WalletClient,
  ) {}

  settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResult> {
    return serial(this.wallet.account!.address, () => this.settleNow(payload, requirements));
  }

  private async settleNow(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResult> {
    const { authorization: a, signature } = payload.payload;
    try {
      const hash = await this.wallet.writeContract({
        address: requirements.asset,
        abi: usdcAbi,
        functionName: "transferWithAuthorization",
        args: [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, signature],
        account: this.wallet.account!,
        chain: this.wallet.chain,
      });
      const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") return { success: false, errorReason: "transfer_reverted", transaction: hash };
      return { success: true, transaction: hash, payer: a.from };
    } catch (err) {
      return { success: false, errorReason: err instanceof Error ? err.message.split("\n")[0] : "settle_failed" };
    }
  }
}
