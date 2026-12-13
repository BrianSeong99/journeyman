/**
 * x402 v2, `exact` scheme, EVM (EIP-3009). Only what the seller side needs:
 * build the payment requirement, encode the 402, and check the buyer's payload
 * against what we asked for before handing it to a settler.
 */
import { z } from "zod";

export const X402_VERSION = 2 as const;
export const HEADER_REQUIRED = "PAYMENT-REQUIRED";
export const HEADER_SIGNATURE = "PAYMENT-SIGNATURE";
export const HEADER_RESPONSE = "PAYMENT-RESPONSE";

export interface PaymentRequirements {
  scheme: "exact";
  network: string; // CAIP-2, e.g. eip155:5042002
  amount: string; // base units, decimal string
  asset: `0x${string}`;
  payTo: `0x${string}`;
  maxTimeoutSeconds: number;
  extra: { name: string; version: string; assetTransferMethod: "eip3009" };
}

export interface ResourceInfo {
  url: string;
  description: string;
  mimeType: string;
}

const hex = z.string().regex(/^0x[a-fA-F0-9]*$/) as z.ZodType<`0x${string}`>;
const addr = z.string().regex(/^0x[a-fA-F0-9]{40}$/) as z.ZodType<`0x${string}`>;
const uintString = z.string().regex(/^\d+$/);

export const paymentPayloadSchema = z.object({
  x402Version: z.literal(X402_VERSION),
  resource: z.object({ url: z.string(), description: z.string().optional(), mimeType: z.string().optional() }).optional(),
  accepted: z.object({
    scheme: z.literal("exact"),
    network: z.string(),
    amount: uintString,
    asset: addr,
    payTo: addr,
    maxTimeoutSeconds: z.number(),
    extra: z.record(z.string(), z.unknown()).optional(),
  }),
  payload: z.object({
    signature: hex,
    authorization: z.object({
      from: addr,
      to: addr,
      value: uintString,
      validAfter: uintString,
      validBefore: uintString,
      nonce: hex,
    }),
  }),
  extensions: z.record(z.string(), z.unknown()).optional(),
});
export type PaymentPayload = z.infer<typeof paymentPayloadSchema>;

export const b64encode = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64");
export const b64decode = (value: string): unknown => JSON.parse(Buffer.from(value, "base64").toString("utf8"));

export function paymentRequiredBody(resource: ResourceInfo, requirements: PaymentRequirements, error: string) {
  return { x402Version: X402_VERSION, error, resource, accepts: [requirements] };
}

export function decodePaymentHeader(header: string): PaymentPayload {
  let raw: unknown;
  try {
    raw = b64decode(header);
  } catch {
    throw new PaymentError("PAYMENT-SIGNATURE is not valid base64 JSON");
  }
  const parsed = paymentPayloadSchema.safeParse(raw);
  if (!parsed.success) throw new PaymentError(`malformed payment payload: ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}

export class PaymentError extends Error {}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The buyer chooses what to sign, so never trust `accepted` on its own:
 * every field that decides where money goes is compared to our requirement.
 */
export function assertMatches(payload: PaymentPayload, req: PaymentRequirements, nowSeconds: number): void {
  const { accepted, payload: inner } = payload;
  const auth = inner.authorization;
  if (accepted.network !== req.network) throw new PaymentError("wrong network");
  if (!same(accepted.asset, req.asset)) throw new PaymentError("wrong asset");
  if (!same(accepted.payTo, req.payTo) || !same(auth.to, req.payTo)) throw new PaymentError("wrong recipient");
  if (accepted.amount !== req.amount || auth.value !== req.amount) throw new PaymentError("wrong amount");
  if (BigInt(auth.validAfter) > BigInt(nowSeconds)) throw new PaymentError("authorization not yet valid");
  if (BigInt(auth.validBefore) <= BigInt(nowSeconds)) throw new PaymentError("authorization expired");
}
