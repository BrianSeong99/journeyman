import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { createTestClient, http, publicActions, walletActions, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sign } from "@octokit/webhooks-methods";
import { usdcAbi } from "../src/abi.js";
import { createApp } from "../src/app.js";
import { Attester } from "../src/attester.js";
import { chainFor, Escrow, makeClients } from "../src/chain.js";
import { FakeGitHub } from "../src/github.js";
import { BountyService } from "../src/service.js";
import { LocalSettler } from "../src/settle/local.js";
import { Store } from "../src/store.js";

// Anvil's well-known dev keys. Never use on a real network.
export const KEYS = {
  deployer: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  server: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  attester: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  requester: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  worker: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
} as const satisfies Record<string, Hex>;

export const WEBHOOK_SECRET = "test-secret";

const artifact = (name: string, file = name) =>
  JSON.parse(readFileSync(new URL(`../../contracts/out/${file}.sol/${name}.json`, import.meta.url), "utf8")) as { abi: unknown[]; bytecode: { object: Hex } };

export async function startAnvil(port: number, forkUrl?: string): Promise<ChildProcess> {
  const args = ["--port", String(port), "--silent", ...(forkUrl ? ["--fork-url", forkUrl] : [])];
  const proc = spawn(process.env.ANVIL_BIN ?? "anvil", args, { stdio: "ignore" });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 300; i++) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) });
      if (res.ok) return proc;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw new Error("anvil did not start. Install Foundry or set ANVIL_BIN.");
}

/** Deploys MockUSDC + IssueEscrow on a fresh anvil and wires a full in-process server. */
export async function setup(port: number, overrides: { autoSubmit?: boolean; chainId?: number; usdcAt?: Hex; dataFile?: string; now?: () => number; fundRatePerMinute?: number; maxActiveClaims?: number; requireTaskForm?: boolean } = {}) {
  const rpcUrl = `http://127.0.0.1:${port}`;
  const chainId = overrides.chainId ?? 31337;
  const chain = chainFor(chainId, rpcUrl);
  const accounts = {
    deployer: privateKeyToAccount(KEYS.deployer),
    server: privateKeyToAccount(KEYS.server),
    attester: privateKeyToAccount(KEYS.attester),
    requester: privateKeyToAccount(KEYS.requester),
    worker: privateKeyToAccount(KEYS.worker),
  };

  const admin = createTestClient({ chain, mode: "anvil", transport: http(rpcUrl), account: accounts.deployer, pollingInterval: 50 }).extend(publicActions).extend(walletActions);

  const deploy = async (name: string, args: unknown[], file?: string) => {
    const { abi, bytecode } = artifact(name, file);
    const hash = await admin.deployContract({ abi, bytecode: bytecode.object, args } as never);
    const receipt = await admin.waitForTransactionReceipt({ hash });
    return receipt.contractAddress!;
  };
  let usdc = await deploy("MockUSDC", []);
  if (overrides.usdcAt) {
    // On a fork of Arc the real USDC can't move funds (it relies on a chain-level
    // precompile anvil doesn't have), so put the EIP-3009 mock at USDC's real address.
    // Same address, chain id and EIP-712 domain as the real token.
    const code = await admin.getCode({ address: usdc });
    await admin.setCode({ address: overrides.usdcAt, bytecode: code! });
    usdc = overrides.usdcAt;
  }
  const escrowAddress = await deploy("IssueEscrow", [usdc, accounts.attester.address]);

  const mintHash = await admin.writeContract({ address: usdc, abi: usdcAbi, functionName: "mint", args: [accounts.requester.address, 1_000_000_000n] });
  await admin.waitForTransactionReceipt({ hash: mintHash });

  const { publicClient, wallet } = makeClients(chain, accounts.server, { pollingInterval: 50 });
  const escrow = new Escrow(publicClient, wallet, escrowAddress, usdc);
  const attester = new Attester(accounts.attester, chainId, escrowAddress);
  const github = new FakeGitHub();
  const store = new Store(overrides.dataFile);
  const service = new BountyService(
    { escrow, settler: new LocalSettler(publicClient, wallet), attester, github, store },
    {
      network: `eip155:${chainId}`,
      usdc,
      payTo: accounts.server.address,
      explorerUrl: "http://explorer.local",
      publicUrl: "http://journeyman.local",
      bountyLabel: "bounty",
      maxBountyUsdc: 50,
      defaultDeadlineHours: 168,
      autoSubmit: overrides.autoSubmit ?? true,
      maxTimeoutSeconds: 300,
      now: overrides.now,
      maxActiveClaims: overrides.maxActiveClaims,
      requireTaskForm: overrides.requireTaskForm,
    },
  );
  const app = createApp({ service, store, webhookSecret: WEBHOOK_SECRET, publicUrl: "http://journeyman.local", fundRatePerMinute: overrides.fundRatePerMinute ?? 100_000, info: { name: "journeyman", network: `eip155:${chainId}`, escrow: escrowAddress, usdc, settler: "local", explorerUrl: "http://explorer.local", bountyLabel: "bounty" } });

  /** fetch() bound to the in-process app, so the buyer client can be used unchanged. */
  const appFetch: typeof fetch = async (input, init) => app.request(String(input), init as RequestInit);

  const webhook = async (event: string, body: unknown, secret = WEBHOOK_SECRET) => {
    const raw = JSON.stringify(body);
    return app.request("/webhooks/github", {
      method: "POST",
      headers: { "content-type": "application/json", "x-github-event": event, "x-hub-signature-256": await sign(secret, raw) },
      body: raw,
    });
  };

  const balanceOf = (who: Hex) => publicClient.readContract({ address: usdc, abi: usdcAbi, functionName: "balanceOf", args: [who] });

  return { app, appFetch, webhook, balanceOf, attester, accounts, usdc, escrowAddress, escrow, github, store, service, publicClient, admin, chain, rpcUrl };
}
