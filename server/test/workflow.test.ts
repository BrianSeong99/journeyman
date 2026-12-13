import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import * as say from "../src/messages.js";
import { outsideScope, parseCommand, parseTask, submittedBy } from "../src/task.js";
import { Store } from "../src/store.js";

const form = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `### ${k}\n\n${v}`).join("\n\n");

describe("issue form", () => {
  it("reads a complete task", () => {
    const t = parseTask(form({ Goal: "divide() throws on zero", "Done when": "`npm test -- divide` passes", "Files in scope": "src/divide.ts\n- `test/divide.test.ts` (add cases only)\ndocs/", "Out of scope": "CI", Size: "M (a few hours)" }));
    expect(t.missing).toEqual([]);
    expect(t.scope).toEqual(["src/divide.ts", "test/divide.test.ts", "docs/"]);
    expect(t.size).toBe("M");
  });

  it("names the sections that are empty", () => {
    expect(parseTask(form({ Goal: "x", "Done when": "_No response_", "Files in scope": "" })).missing).toEqual(["Done when", "Files in scope"]);
    expect(parseTask("just some text").missing).toEqual(["Goal", "Done when", "Files in scope"]);
    expect(parseTask("").missing).toHaveLength(3);
  });

  it("matches files against the scope: exact paths, folders and globs", () => {
    const scope = ["src/divide.ts", "docs/", "test/**/*.test.ts", "packages/*/README.md", "lib"];
    expect(outsideScope(["src/divide.ts", "docs/a/b.md", "test/unit/x.test.ts", "test/x.test.ts", "packages/core/README.md", "lib/a.ts"], scope)).toEqual([]);
    expect(outsideScope(["src/divide.tsx", "src/other.ts", ".github/workflows/ci.yml", "test/x.ts", "packages/a/b/README.md", "library/a.ts", "docsx/a.md"], scope)).toHaveLength(7);
  });
});

describe("comments and templates", () => {
  it("only a bare command on the first line counts", () => {
    expect(parseCommand("/claim")).toBe("claim");
    expect(parseCommand("  /Claim \n\nthanks")).toBe("claim");
    expect(parseCommand("/unclaim")).toBe("unclaim");
    for (const text of ["I'll /claim this", "/claim please", "/claimed", "", "> /claim", "hello\n/claim"]) expect(parseCommand(text)).toBeNull();
  });

  it("reads who submitted the pull request", () => {
    expect(submittedBy("- [x] A person: @me\n- [ ] An agent, operated by @")).toBe("person");
    expect(submittedBy("- [ ] A person: @\n- [X] An agent, operated by @me (model/tool: x)")).toBe("agent");
    expect(submittedBy("- [ ] A person\n- [ ] An agent")).toBeNull();
    expect(submittedBy("- [x] A person\n- [x] An agent")).toBeNull();
  });

  it("every bot comment starts with a bold status line and ends with its marker", () => {
    const samples = [
      say.openForFunding({ publicUrl: "https://j", repo: "a/b", issue: 1, unit: "0.00001", size: "S" }),
      say.notReady(["Goal"]),
      say.funded({ amount: "0.00001", fundTx: "https://x/tx/0x1", funder: "0xabc", deadline: 1_900_000_000, issue: 1, claimHours: 24 }),
      say.claimStatus({ by: "ann", expiresAt: 1_900_000_000_000 }),
      say.claimStatus({ expired: "ann" }),
      say.pullCheck({ tasks: [{ issue: 1, state: "funded", amount: "0.00001", outside: [], scopeListed: true }], wallet: "0xabc", submittedBy: "agent", editedBy: null, files: 2 }),
      say.held({ issue: 1, reason: "no_wallet" }),
      say.paid({ amount: "0.00001", worker: "0xabc", pr: 2, tx: "https://x/tx/0x2" }),
      say.refunded({ amount: "0.00001", funder: "0xabc", tx: "https://x/tx/0x3" }),
      say.superseded({ issue: 1, pr: 2 }),
    ];
    for (const body of samples) {
      expect(body).toMatch(/^\*\*[A-Z][^*]+\*\*/);
      expect(body).toMatch(/<!-- journeyman:[\w-]+ -->$/);
    }
    expect(samples[2]).toContain("2030-03-17T17:46:40Z");
  });

  it("the task check lists every problem in its first line", () => {
    const body = say.pullCheck({ tasks: [{ issue: 3, state: "funded", amount: "1", outside: ["ci.yml"], scopeListed: true }], wallet: null, submittedBy: null, editedBy: "boss", files: 1 });
    expect(body.split("\n")[0]).toBe("**Needs changes before merge:** changes files outside the task's scope; no payout wallet; description was edited by someone else; author not stated.");
  });
});

describe("rate limit", () => {
  it("answers 429 with Retry-After once a client passes its allowance, per client", async () => {
    const service = { quote: async () => { throw new Error("unreachable"); } } as never;
    const app = createApp({ service, store: new Store(), webhookSecret: "s", publicUrl: "http://j", info: {}, fundRatePerMinute: 3 });
    const call = (ip: string) => app.request("/fund", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: "{}" });
    for (let i = 0; i < 3; i++) expect((await call("1.1.1.1")).status).toBe(400);
    const blocked = await call("1.1.1.1");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await call("2.2.2.2")).status).toBe(400);
  });
});

describe("GitHub App identity", () => {
  it("signs a token GitHub can verify with the App's public key", async () => {
    const { generateKeyPairSync, createVerify } = await import("node:crypto");
    const { appJwt, botLogin, botEmail } = await import("../src/github-app.js");
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwt = appJwt({ id: 4242, pem: privateKey.export({ type: "pkcs1", format: "pem" }).toString() }, 1_800_000_000);
    const [header, payload, signature] = jwt.split(".") as [string, string, string];
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toEqual({ iat: 1_799_999_970, exp: 1_800_000_540, iss: "4242" });
    expect(createVerify("RSA-SHA256").update(`${header}.${payload}`).verify(publicKey, Buffer.from(signature, "base64url"))).toBe(true);
    expect(botLogin({ slug: "nyx-journeyman" })).toBe("nyx-journeyman[bot]");
    expect(botEmail({ slug: "nyx-journeyman", botUserId: 99 })).toBe("99+nyx-journeyman[bot]@users.noreply.github.com");
  });
});
