import { z } from "zod";

const address = z.string().regex(/^0x[a-fA-F0-9]{40}$/, "expected a 0x address") as z.ZodType<`0x${string}`>;
const privateKey = z.string().regex(/^0x[a-fA-F0-9]{64}$/, "expected a 0x private key") as z.ZodType<`0x${string}`>;

const schema = z.object({
  PORT: z.coerce.number().default(8787),
  PUBLIC_URL: z.string().url().default("http://localhost:8787"),

  // Chain
  RPC_URL: z.string().url().default("https://rpc.testnet.arc.io"),
  CHAIN_ID: z.coerce.number().default(5042002),
  EXPLORER_URL: z.string().url().default("https://explorer.testnet.arc.io"),
  USDC_ADDRESS: address.default("0x3600000000000000000000000000000000000000"),
  ESCROW_ADDRESS: address,

  // Keys. SERVER_PRIVATE_KEY receives x402 payments (payTo) and forwards them
  // into escrow. ATTESTER_PRIVATE_KEY only signs release/refund messages.
  SERVER_PRIVATE_KEY: privateKey,
  ATTESTER_PRIVATE_KEY: privateKey,

  // x402 settlement: "circle" uses Circle's Facilitator Service,
  // "local" submits the EIP-3009 transfer itself (anvil / any EVM chain).
  SETTLER: z.enum(["circle", "local"]).default("circle"),
  CIRCLE_FACILITATOR_URL: z.string().url().default("https://api.circle.com/v1/facilitator/x402"),
  CIRCLE_API_KEY: z.string().optional(),

  // GitHub. Leave GITHUB_TOKEN unset to run with the in-memory fake.
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().default("dev-secret"),
  BOUNTY_LABEL: z.string().default("bounty"),

  // Guard rails
  MAX_BOUNTY_USDC: z.coerce.number().default(50),
  // The smallest reward, and the amount the bot suggests. 0.00001 USDC is 10 base units.
  TASK_UNIT_USDC: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/).default("0.00001"),
  // How long a /claim holds a task, and how many one person may hold at once.
  CLAIM_HOURS: z.coerce.number().positive().default(24),
  MAX_ACTIVE_CLAIMS: z.coerce.number().int().positive().default(2),
  // An issue closed as "completed" with nothing merged is refunded after this long.
  CLOSE_GRACE_SECONDS: z.coerce.number().min(0).default(120),
  // Refuse to fund a task whose issue form is incomplete.
  REQUIRE_TASK_FORM: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  // Calls to /fund allowed per client per minute.
  FUND_RATE_PER_MINUTE: z.coerce.number().int().positive().default(30),
  DEFAULT_DEADLINE_HOURS: z.coerce.number().default(168),
  // When true the server submits release/refund itself. When false it only
  // posts the signature and the worker claims with its own wallet.
  AUTO_SUBMIT: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  DATA_FILE: z.string().default("./data/journeyman.json"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
