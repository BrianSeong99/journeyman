import type { PaymentPayload, PaymentRequirements } from "../x402.js";

export interface SettleResult {
  success: boolean;
  transaction?: `0x${string}`;
  payer?: `0x${string}`;
  /** Set when the settler could not finish, e.g. "settlement_pending". */
  errorReason?: string;
}

/** Moves the buyer's signed payment on chain. One implementation per rail. */
export interface Settler {
  readonly name: string;
  settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResult>;
}
