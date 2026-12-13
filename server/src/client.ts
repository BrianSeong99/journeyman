/**
 * Buyer side of x402 `exact` (EIP-3009). What a requester agent runs:
 * call the endpoint, read the 402, sign, call again.
 */
import { toHex, type LocalAccount } from "viem";
import { randomBytes } from "node:crypto";
import { b64decode, b64encode, HEADER_REQUIRED, HEADER_SIGNATURE, X402_VERSION, type PaymentPayload, type PaymentRequirements } from "./x402.js";

export interface PayOptions {
  /** Refuse to sign for more than this many base units. The agent's spending cap. */
  maxAmount: bigint;
  fetch?: typeof fetch;
}

export async function signPayment(account: LocalAccount, req: PaymentRequirements, resource?: PaymentPayload["resource"]): Promise<PaymentPayload> {
  const chainId = Number(req.network.split(":")[1]);
  const now = Math.floor(Date.now() / 1000);
  const authorization = {
    from: account.address,
    to: req.payTo,
    value: req.amount,
    validAfter: "0",
    validBefore: String(now + req.maxTimeoutSeconds),
    nonce: toHex(randomBytes(32)),
  };
  const signature = await account.signTypedData({
    domain: { name: req.extra.name, version: req.extra.version, chainId, verifyingContract: req.asset },
    types: {
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message: {
      from: authorization.from,
      to: authorization.to,
      value: BigInt(authorization.value),
      validAfter: 0n,
      validBefore: BigInt(authorization.validBefore),
      nonce: authorization.nonce,
    },
  });
  return { x402Version: X402_VERSION, resource, accepted: req, payload: { signature, authorization } };
}

/** fetch() that pays a 402 once, within `maxAmount`. */
export async function payFetch(url: string, init: RequestInit, account: LocalAccount, opts: PayOptions): Promise<Response> {
  const doFetch = opts.fetch ?? fetch;
  const first = await doFetch(url, init);
  if (first.status !== 402) return first;

  const header = first.headers.get(HEADER_REQUIRED);
  if (!header) throw new Error("402 without a PAYMENT-REQUIRED header");
  const required = b64decode(header) as { resource?: PaymentPayload["resource"]; accepts: PaymentRequirements[] };
  const req = required.accepts.find((a) => a.scheme === "exact" && a.extra?.assetTransferMethod === "eip3009");
  if (!req) throw new Error("no exact/eip3009 payment option offered");
  if (BigInt(req.amount) > opts.maxAmount) throw new Error(`price ${req.amount} is above the cap ${opts.maxAmount}`);

  const payment = await signPayment(account, req, required.resource);
  const headers = new Headers(init.headers);
  headers.set(HEADER_SIGNATURE, b64encode(payment));
  return doFetch(url, { ...init, headers });
}
