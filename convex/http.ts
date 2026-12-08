/**
 * n8n -> Convex HTTP endpoints. Every request must carry a valid HMAC
 * signature made with HMAC_SECRET_N8N_TO_CONVEX; anything else gets 401
 * before any data is read.
 */
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { automationEnv } from "./lib/env";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "./lib/hmac";
import { AUTOMATION_KINDS, AUTOMATION_OUTCOMES } from "./lib/domain";
import type { OverdueLoans, RecordEventResult } from "./automation";

const MAX_BODY_BYTES = 16 * 1024;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

type SignedHandler = (ctx: ActionCtx, body: unknown) => Promise<Response>;

/** Reads the raw body, verifies the signature, then hands over parsed JSON. */
function signed(handler: SignedHandler) {
  return httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    if (rawBody.length > MAX_BODY_BYTES) return json(413, { error: "Body too large." });

    const verdict = await verifySignature({
      secret: automationEnv.inboundSecret(),
      rawBody,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    if (!verdict.ok) {
      // The reason is logged server-side only; callers just get 401.
      console.warn(`Rejected automation request: ${verdict.reason}`);
      return json(401, { error: "Invalid signature." });
    }

    let body: unknown;
    try {
      body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return json(400, { error: "Body must be JSON." });
    }
    return handler(ctx, body);
  });
}

const isString = (value: unknown): value is string => typeof value === "string";
const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  isString(value) && (values as readonly string[]).includes(value);

const http = httpRouter();

/** Daily reminder workflow: which loans are overdue right now. */
http.route({
  path: "/automation/overdue-loans",
  method: "POST",
  handler: signed(async (ctx) => {
    const overdue: OverdueLoans = await ctx.runQuery(internal.automation.overdueLoans, {});
    return json(200, overdue);
  }),
});

/** Both workflows: record the outcome of a notification or reminder. */
http.route({
  path: "/automation/events",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const b = (body ?? {}) as Record<string, unknown>;
    if (
      !isString(b.idempotencyKey) ||
      !isString(b.loanId) ||
      !oneOf(AUTOMATION_KINDS, b.kind) ||
      !oneOf(AUTOMATION_OUTCOMES, b.outcome) ||
      !isString(b.channel) ||
      (b.detail !== undefined && !isString(b.detail))
    ) {
      return json(400, { error: "Invalid event payload." });
    }
    const result: RecordEventResult = await ctx.runMutation(internal.automation.recordEvent, {
      idempotencyKey: b.idempotencyKey,
      loanId: b.loanId,
      kind: b.kind,
      outcome: b.outcome,
      channel: b.channel,
      detail: b.detail,
    });
    const status = { created: 201, upgraded: 200, duplicate: 200, conflict: 409, invalid: 400 }[
      result.status
    ];
    return json(status, result);
  }),
});

export default http;
