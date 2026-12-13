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
  /** Calls to /fund allowed per client per minute. */
  fundRatePerMinute?: number;
}

/** Fixed-window counter per client. Enough to stop one caller from hammering /fund. */
function rateLimit(perMinute: number) {
  const hits = new Map<string, { windowStart: number; count: number }>();
  return (key: string, now = Date.now()) => {
    const h = hits.get(key);
    if (!h || now - h.windowStart >= 60_000) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { windowStart: now, count: 1 });
      return 0;
    }
    h.count++;
    return h.count > perMinute ? Math.ceil((h.windowStart + 60_000 - now) / 1000) : 0;
  };
}

export function createApp({ service, store, webhookSecret, publicUrl, info, fundRatePerMinute = 30 }: AppDeps) {
  const app = new Hono();
  const limited = rateLimit(fundRatePerMinute);
  app.use("/api/*", cors());

  app.get("/health", (c) => c.json({ ok: true }));

  // ---- x402: fund an issue ---------------------------------------------
  app.post("/fund", async (c) => {
    const client = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || c.req.header("x-real-ip") || "direct";
    const retryAfter = limited(client);
    if (retryAfter > 0) {
      c.header("Retry-After", String(retryAfter));
      return c.json({ error: "too many requests" }, 429);
    }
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
      issue?: { number: number; state_reason?: string | null; pull_request?: unknown };
      label?: { name?: string };
      comment?: { body?: string; user?: { login?: string; type?: string } };
      pull_request?: { number: number; merged?: boolean };
    };
    const repo = body.repository?.full_name?.toLowerCase();
    if (!repo) return c.json({ ignored: "no repository" });

    if (event === "issues" && body.issue) {
      const n = body.issue.number;
      if (body.action === "labeled" && body.label?.name === info.bountyLabel) {
        await service.onIssueLabeled(repo, n);
        return c.json({ handled: "issue_labeled" });
      }
      if (body.action === "edited") {
        await service.onIssueEdited(repo, n);
        return c.json({ handled: "issue_edited" });
      }
      if (body.action === "closed") {
        const tx = await service.onIssueClosed(repo, n, body.issue.state_reason ?? "not_planned");
        return c.json({ handled: "issue_closed", refundTx: tx ?? null });
      }
      if (body.action === "reopened") {
        await service.onIssueReopened(repo, n);
        return c.json({ handled: "issue_reopened" });
      }
    }
    // Comments on issues only (GitHub sends pull request comments here too). Agents may be bot accounts,
    // so the only comments skipped are this server's own, which always carry its marker.
    if (event === "issue_comment" && body.action === "created" && body.issue && !body.issue.pull_request && body.comment?.user?.login && !(body.comment.body ?? "").includes("<!-- journeyman:")) {
      const result = await service.onComment(repo, body.issue.number, body.comment.user.login, body.comment.body ?? "");
      return c.json({ handled: "comment", result });
    }
    if (event === "pull_request" && body.pull_request) {
      const n = body.pull_request.number;
      if (body.action === "opened" || body.action === "reopened" || body.action === "edited" || body.action === "synchronize") {
        await service.onPullChanged(repo, n);
        return c.json({ handled: "pull_changed" });
      }
      if (body.action === "closed" && body.pull_request.merged) {
        const released = await service.onPullMerged(repo, n);
        return c.json({ handled: "pull_merged", released });
      }
      if (body.action === "closed") {
        await service.onPullClosed(repo, n);
        return c.json({ handled: "pull_closed" });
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
