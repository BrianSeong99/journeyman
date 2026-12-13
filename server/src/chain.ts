import { createPublicClient, createWalletClient, defineChain, http, maxUint256, type Chain, type LocalAccount, type PublicClient, type WalletClient } from "viem";
import { escrowAbi, usdcAbi } from "./abi.js";

export function chainFor(chainId: number, rpcUrl: string, explorerUrl?: string): Chain {
  return defineChain({
    id: chainId,
    name: chainId === 5042002 ? "Arc Testnet" : chainId === 31337 ? "Anvil" : `Chain ${chainId}`,
    // On Arc the gas token is USDC with 18 decimals. The ERC-20 view has 6.
    nativeCurrency: chainId === 31337 ? { name: "Ether", symbol: "ETH", decimals: 18 } : { name: "USDC", symbol: "USDC", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    blockExplorers: explorerUrl ? { default: { name: "Explorer", url: explorerUrl } } : undefined,
  });
}

export function makeClients(chain: Chain, account: LocalAccount, opts: { pollingInterval?: number } = {}) {
  const transport = http(chain.rpcUrls.default.http[0]);
  const publicClient = createPublicClient({ chain, transport, pollingInterval: opts.pollingInterval }) as PublicClient;
  const wallet = createWalletClient({ chain, transport, account, pollingInterval: opts.pollingInterval }) as WalletClient;
  return { publicClient, wallet };
}

/**
 * One wallet, one transaction at a time. Two sends at once would pick the same
 * nonce and one would fail, so everything the server wallet sends goes through here.
 */
const queues = new Map<string, Promise<unknown>>();
export function serial<T>(account: string, fn: () => Promise<T>): Promise<T> {
  const key = account.toLowerCase();
  const run = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  queues.set(
    key,
    run.catch(() => {}),
  );
  return run;
}

export const ONCHAIN_STATUS = ["none", "funded", "released", "refunded"] as const;

/** Thin typed wrapper over the escrow and USDC contracts. */
export class Escrow {
  constructor(
    readonly publicClient: PublicClient,
    readonly wallet: WalletClient,
    readonly address: `0x${string}`,
    readonly usdc: `0x${string}`,
  ) {}

  private get account() {
    return this.wallet.account!;
  }

  private send(request: Parameters<WalletClient["writeContract"]>[0]) {
    return serial(this.account.address, () => this.sendNow(request));
  }

  private async sendNow(request: Parameters<WalletClient["writeContract"]>[0]) {
    const hash = await this.wallet.writeContract(request);
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`transaction reverted: ${hash}`);
    return hash;
  }

  async read(bountyId: `0x${string}`) {
    const [funder, deadline, status, amount] = await this.publicClient.readContract({
      address: this.address,
      abi: escrowAbi,
      functionName: "bounties",
      args: [bountyId],
    });
    return { funder, deadline: Number(deadline), status: ONCHAIN_STATUS[status] ?? "none", amount };
  }

  /** Moves `amount` from the server wallet into escrow, recording `funder` for refunds. */
  async fund(bountyId: `0x${string}`, funder: `0x${string}`, amount: bigint, deadline: number) {
    const allowance = await this.publicClient.readContract({
      address: this.usdc,
      abi: usdcAbi,
      functionName: "allowance",
      args: [this.account.address, this.address],
    });
    if (allowance < amount) {
      // Approve once, not per bounty: the escrow only ever pulls what fund() is told to.
      await this.send({ address: this.usdc, abi: usdcAbi, functionName: "approve", args: [this.address, maxUint256], account: this.account, chain: this.wallet.chain });
    }
    return this.send({ address: this.address, abi: escrowAbi, functionName: "fund", args: [bountyId, funder, amount, BigInt(deadline)], account: this.account, chain: this.wallet.chain });
  }

  release(bountyId: `0x${string}`, worker: `0x${string}`, prNumber: number, signature: `0x${string}`) {
    return this.send({ address: this.address, abi: escrowAbi, functionName: "release", args: [bountyId, worker, BigInt(prNumber), signature], account: this.account, chain: this.wallet.chain });
  }

  refund(bountyId: `0x${string}`, signature: `0x${string}`) {
    return this.send({ address: this.address, abi: escrowAbi, functionName: "refund", args: [bountyId, signature], account: this.account, chain: this.wallet.chain });
  }

  /** Used only to return a settled payment when the escrow call fails afterwards. */
  transferUsdc(to: `0x${string}`, amount: bigint) {
    return this.send({ address: this.usdc, abi: usdcAbi, functionName: "transfer", args: [to, amount], account: this.account, chain: this.wallet.chain });
  }
}
