import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { verify } from "@octokit/webhooks-methods";
import { z } from "zod";
import { BountyService, RequestError } from "./service.js";
import type { Store } from "./store.js";
import { decodePaymentHeader, HEADER_REQUIRED, HEADER_RESPONSE, HEADER_SIGNATURE, PaymentError, b64encode, paymentRequiredBody } from "./x402.js";

const fundBody = z.object({
  // GitHub names are case-insensitive; lowercase so one issue maps to exactly one bounty.
  repo: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, "repo must look like owner/name")
    .transform((r) => r.toLowerCase()),
  issue: z.coerce.number().int().positive(),
  // Plain decimal only: no exponents, hex, spaces or more precision than USDC has.
  amount: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().regex(/^\d{1,9}(\.\d{1,6})?$/, "amount must be a plain decimal number of USDC with at most 6 decimal places")),
  // At least an hour, so a bounty can't expire before it is even locked.
  deadlineHours: z.coerce.number().min(1).max(24 * 90).optional(),
});

export interface AppDeps {
  service: BountyService;
  store: Store;
  webhookSecret: string;
  publicUrl: string;
  info: Record<string, unknown>;
}

export function createApp({ service, store, webhookSecret, publicUrl, info }: AppDeps) {
  const app = new Hono();
  app.use("/api/*", cors());

  app.get("/health", (c) => c.json({ ok: true }));

  // ---- x402: fund an issue ---------------------------------------------
  app.post("/fund", async (c) => {
    const parsed = fundBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "invalid body" }, 400);
    const req = parsed.data;
    const resource = { url: `${publicUrl}/fund`, description: `Bounty for ${req.repo}#${req.issue}`, mimeType: "application/json" };

    try {
      const header = c.req.header(HEADER_SIGNATURE);
      if (!header) {
        const { requirements } = await service.quote(req);
        const body = paymentRequiredBody(resource, requirements, `${HEADER_SIGNATURE} header is required`);
        c.header(HEADER_REQUIRED, b64encode(body));
        return c.json(body, 402);
      }

      const payload = decodePaymentHeader(header);
      const { record, settleTx, fundTx, payer } = await service.fund(req, payload);
      c.header(HEADER_RESPONSE, b64encode({ success: true, transaction: settleTx, network: payload.accepted.network, payer }));
      return c.json({ bountyId: record.bountyId, status: record.status, amount: record.amount, settleTx, fundTx, issueUrl: record.issueUrl });
    } catch (err) {
      if (err instanceof RequestError) return c.json({ error: err.message }, err.status);
      if (err instanceof PaymentError) {
        // Per x402: a payment that fails gets a fresh 402 with the reason.
        const { requirements } = await service.quote(req).catch(() => ({ requirements: undefined }));
        if (!requirements) return c.json({ error: err.message }, 402);
        const body = paymentRequiredBody(resource, requirements, err.message);
        c.header(HEADER_REQUIRED, b64encode(body));
        return c.json(body, 402);
      }
      throw err;
    }
  });

  // ---- GitHub webhooks ---------------------------------------------------
  app.post("/webhooks/github", async (c) => {
    const raw = await c.req.text();
    const signature = c.req.header("x-hub-signature-256") ?? "";
    if (!signature || !(await verify(webhookSecret, raw, signature))) return c.json({ error: "bad signature" }, 401);

    const event = c.req.header("x-github-event");
    const body = JSON.parse(raw) as {
      action?: string;
      repository?: { full_name?: string };
      issue?: { number: number; state_reason?: string | null };
      label?: { name?: string };
      pull_request?: { number: number; merged?: boolean };
    };
    const repo = body.repository?.full_name?.toLowerCase();
    if (!repo) return c.json({ ignored: "no repository" });

    if (event === "issues" && body.issue) {
      if (body.action === "labeled" && body.label?.name === info.bountyLabel) {
        await service.onIssueLabeled(repo, body.issue.number);
        return c.json({ handled: "issue_labeled" });
      }
      if (body.action === "closed" && body.issue.state_reason !== "completed") {
        const tx = await service.onIssueClosed(repo, body.issue.number);
        return c.json({ handled: "issue_closed", refundTx: tx ?? null });
      }
    }
    if (event === "pull_request" && body.pull_request) {
      if (body.action === "opened" || body.action === "reopened" || body.action === "edited") {
        await service.onPullOpened(repo, body.pull_request.number);
        return c.json({ handled: "pull_opened" });
      }
      if (body.action === "closed" && body.pull_request.merged) {
        const released = await service.onPullMerged(repo, body.pull_request.number);
        return c.json({ handled: "pull_merged", released });
      }
    }
    return c.json({ ignored: `${event}.${body.action}` });
  });

  // ---- read API for the board and for agents -----------------------------
  app.get("/api/info", (c) => c.json(info));
  app.get("/api/bounties", (c) => {
    const status = c.req.query("status");
    const all = store.list();
    return c.json(status ? all.filter((b) => b.status === status) : all);
  });
  app.get("/api/bounties/:id", (c) => {
    const b = store.get(c.req.param("id"));
    return b ? c.json(b) : c.json({ error: "not found" }, 404);
  });
  app.get("/api/events", (c) => c.json(store.recentEvents(Number(c.req.query("since") ?? 0))));
  app.get("/api/stream", (c) =>
    streamSSE(c, async (stream) => {
      let open = true;
      const off = store.onEvent((e) => void stream.writeSSE({ event: "event", id: String(e.id), data: JSON.stringify(e) }));
      stream.onAbort(() => {
        open = false;
        off();
      });
      while (open) {
        await stream.writeSSE({ event: "ping", data: "" });
        await stream.sleep(15000);
      }
    }),
  );

  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
