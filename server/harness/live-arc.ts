/**
 * Read-only checks against the real USDC contract on Arc (no transactions sent).
 *
 *   npx tsx harness/live-arc.ts [testnet|mainnet]
 *
 * 1. Token facts and the EIP-712 domain our buyer client signs against.
 * 2. Simulates (eth_call) the exact transferWithAuthorization the server would
 *    submit, signed by our client code, from a throwaway account. A balance
 *    override gives that account funds inside the simulation only.
 */
import { createPublicClient, hashDomain, http, keccak256, parseAbi, toHex, parseSignature, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { signPayment } from "../src/client.js";
import type { PaymentRequirements } from "../src/x402.js";

const NET = (process.argv[2] ?? "testnet") as "testnet" | "mainnet";
const CFG = { testnet: { rpc: "https://rpc.testnet.arc.io", chainId: 5042002 }, mainnet: { rpc: "https://rpc.mainnet.arc.io", chainId: 5042 } }[NET];
const USDC = "0x3600000000000000000000000000000000000000" as const;
const abi = parseAbi([
  "function name() view returns (string)",
  "function version() view returns (string)",
  "function decimals() view returns (uint8)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function TRANSFER_WITH_AUTHORIZATION_TYPEHASH() view returns (bytes32)",
  "function balanceOf(address) view returns (uint256)",
  "function authorizationState(address, bytes32) view returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
]);
const client = createPublicClient({ transport: http(CFG.rpc) });
const read = (functionName: string, args: unknown[] = []) => client.readContract({ address: USDC, abi, functionName, args } as never).catch((e: Error) => `ERROR ${e.message.split("\n")[0]}`);
const out: Record<string, unknown> = { network: NET, rpc: CFG.rpc };

out.chainId = await client.getChainId();
out.name = await read("name");
out.version = await read("version");
out.decimals = await read("decimals");
out.domainSeparatorOnChain = await read("DOMAIN_SEPARATOR");
out.domainSeparatorWeSign = hashDomain({
  domain: { name: "USDC", version: "2", chainId: CFG.chainId, verifyingContract: USDC },
  types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }] },
});
out.domainMatches = out.domainSeparatorOnChain === out.domainSeparatorWeSign;
out.typehashOnChain = await read("TRANSFER_WITH_AUTHORIZATION_TYPEHASH");
out.typehashWeSign = keccak256(toHex("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"));
out.typehashMatches = out.typehashOnChain === out.typehashWeSign;

const buyer = privateKeyToAccount(generatePrivateKey());
const seller = privateKeyToAccount(generatePrivateKey());
const req: PaymentRequirements = { scheme: "exact", network: `eip155:${CFG.chainId}`, amount: "1000000", asset: USDC, payTo: seller.address, maxTimeoutSeconds: 300, extra: { name: "USDC", version: "2", assetTransferMethod: "eip3009" } };
const { payload } = await signPayment(buyer, req);
const a = payload.authorization;
const base = [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce] as const;
const sig = parseSignature(payload.signature);
// 100 USDC of native balance (18 decimals) for the buyer, inside the simulation only.
const stateOverride = [{ address: buyer.address, balance: 100n * 10n ** 18n }];

const simulate = async (label: string, args: readonly unknown[], override: boolean) => {
  try {
    await client.simulateContract({ address: USDC, abi, functionName: "transferWithAuthorization", args, account: seller.address, ...(override ? { stateOverride } : {}) } as never);
    out[label] = "ok";
  } catch (e) {
    out[label] = `reverted: ${(e as Error).message.split("\n").slice(0, 2).join(" ").slice(0, 220)}`;
  }
};
await simulate("simulate bytes-signature overload, funded", [...base, payload.signature], true);
await simulate("simulate v,r,s overload, funded", [...base, Number(sig.v ?? (sig.yParity ? 28 : 27)), sig.r, sig.s], true);
await simulate("simulate bytes-signature overload, unfunded", [...base, payload.signature], false);
const tampered = (payload.signature.slice(0, -4) + "0000") as Hex;
await simulate("simulate tampered signature, funded", [...base, tampered], true);
await simulate("simulate wrong amount, funded", [a.from, a.to, 2_000_000n, BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, payload.signature], true);

console.log(JSON.stringify(out, null, 2));
