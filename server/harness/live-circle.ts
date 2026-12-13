/**
 * Live check against Circle's Facilitator Service on Arc testnet, with no funds at risk.
 *
 * It sends a correctly formed `exact` settle request from two brand-new random
 * keys. The buyer has no USDC, so the facilitator cannot settle. What we learn
 * is whether Circle accepts our request body and our Facilitator-Seller-Proof:
 * a funds-related rejection means the format and the proof passed.
 */
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { signPayment } from "../src/client.js";
import { CircleFacilitatorSettler } from "../src/settle/circle.js";
import type { PaymentRequirements } from "../src/x402.js";

const BASE = process.env.CIRCLE_FACILITATOR_URL ?? "https://api.circle.com/v1/facilitator/x402";
const CHAIN_ID = Number(process.env.CHAIN_ID ?? 5042002);
const USDC = "0x3600000000000000000000000000000000000000" as const;

const seller = privateKeyToAccount(generatePrivateKey());
const buyer = privateKeyToAccount(generatePrivateKey());
const network = `eip155:${CHAIN_ID}`;

const supported = (await (await fetch(`${BASE}/supported`)).json()) as { kinds: { scheme: string; network: string; asset: string; extra: Record<string, string> }[] };
const kind = supported.kinds.find((k) => k.scheme === "exact" && k.network === network);
console.log("supported exact kind:", JSON.stringify(kind));

const req: PaymentRequirements = {
  scheme: "exact",
  network,
  amount: "1000000",
  asset: USDC,
  payTo: seller.address,
  maxTimeoutSeconds: 12,
  extra: { name: kind?.extra.name ?? "USDC", version: kind?.extra.version ?? "2", assetTransferMethod: "eip3009" },
};

const log: { status: number; body: string }[] = [];
const spy: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const body = await res.clone().text();
  log.push({ status: res.status, body });
  return res;
};

const run = async (label: string, mutate?: (s: CircleFacilitatorSettler) => void, payTo = seller.address) => {
  const settler = new CircleFacilitatorSettler(seller, { baseUrl: BASE, chainId: CHAIN_ID, fetch: spy });
  mutate?.(settler);
  const r = { ...req, payTo };
  const result = await settler.settle(await signPayment(buyer, r, { url: "https://journeyman.test/fund", description: "harness", mimeType: "application/json" }), r);
  const last = log.at(-1)!;
  console.log(`\n[${label}] http ${last.status}\n  body: ${last.body.slice(0, 600)}\n  settler result: ${JSON.stringify(result)}`);
  return { result, last };
};

// 1. Well-formed request, valid proof, unfunded buyer.
await run("valid proof, unfunded buyer");

// 2. Same request with a proof signed by the wrong key: should be rejected for the proof.
const stranger = privateKeyToAccount(generatePrivateKey());
await run("proof signed by a key that is not payTo", (s) => {
  (s as unknown as { seller: typeof stranger }).seller = { ...stranger, address: seller.address } as typeof stranger;
});

// 3. payTo is a contract address (the deployed-USDC address stands in for "some contract").
await run("payTo is a contract address", undefined, USDC);
