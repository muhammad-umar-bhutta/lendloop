/// <reference types="vite/client" />
/**
 * Integration tests that run the real Convex functions against an in-memory
 * backend (convex-test). They prove RBAC is enforced server-side and that
 * the automation endpoints verify signatures and are idempotent.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { toIsoDate } from "./lib/domain";
import { signRequest, verifySignature, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./lib/hmac";
import { overdueReminderKey } from "./lib/idempotency";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const INBOUND = "inbound-test-secret";
const OUTBOUND = "outbound-test-secret";
const DAY = 86_400_000;

function identity(name: string) {
  return {
    name,
    email: `${name.toLowerCase()}@example.test`,
    subject: name,
    issuer: "https://clerk.test",
    tokenIdentifier: `https://clerk.test|${name}`,
  };
}

async function setup() {
  const t = convexTest(schema, modules);
  const as = (name: string) => t.withIdentity(identity(name));
  const ids: Record<string, Id<"users">> = {};
  for (const name of ["Olivia", "Ben", "Sam", "Ada"]) {
    ids[name] = (await as(name).mutation(api.users.store, {}))!;
  }
  await t.run((ctx) => ctx.db.patch(ids.Ada, { role: "admin" }));
  const toolId = await as("Olivia").mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power_tools",
    condition: "good",
    description: "18V",
  });
  return { t, as, ids, toolId };
}

const today = () => toIsoDate(Date.now());
const inDays = (n: number) => toIsoDate(Date.now() + n * DAY);

beforeEach(() => {
  vi.stubEnv("HMAC_SECRET_N8N_TO_CONVEX", INBOUND);
  vi.stubEnv("HMAC_SECRET_CONVEX_TO_N8N", OUTBOUND);
  vi.stubEnv("N8N_LOAN_EVENTS_WEBHOOK_URL", "https://n8n.test/webhook/loan-events");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("RBAC in Convex functions", () => {
  it("rejects anonymous callers on protected functions", async () => {
    const { t } = await setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow(/Sign in first/);
  });

  it("public list exposes only name and category", async () => {
    const { t } = await setup();
    expect(await t.query(api.tools.listPublic, {})).toEqual([
      { name: "Cordless drill", category: "power_tools" },
    ]);
  });

  it("users cannot edit or remove someone else's listing", async () => {
    const { as, toolId } = await setup();
    const edit = { toolId, name: "Mine now", category: "garden", condition: "worn", description: "" } as const;
    await expect(as("Ben").mutation(api.tools.update, edit)).rejects.toThrow(/own listings/);
    await expect(as("Ben").mutation(api.tools.remove, { toolId })).rejects.toThrow(/own listings/);
  });

  it("admins can remove any listing; pending requests get declined", async () => {
    const { t, as, toolId } = await setup();
    const loanId = await as("Ben").mutation(api.loans.request, {
      toolId,
      startDate: today(),
      endDate: inDays(2),
    });
    await as("Ada").mutation(api.tools.remove, { toolId });
    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.status).toBe("declined");
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  });

  it("only the owner approves; only the borrower cancels; strangers do nothing", async () => {
    const { as, toolId } = await setup();
    await expect(
      as("Olivia").mutation(api.loans.request, { toolId, startDate: today(), endDate: today() }),
    ).rejects.toThrow(/your own tool/);

    const loanId = await as("Ben").mutation(api.loans.request, {
      toolId,
      startDate: today(),
      endDate: inDays(1),
    });
    await expect(as("Ben").mutation(api.loans.approve, { loanId })).rejects.toThrow(/owner/);
    await expect(as("Sam").mutation(api.loans.approve, { loanId })).rejects.toThrow(/owner/);
    await expect(as("Ada").mutation(api.loans.approve, { loanId })).rejects.toThrow(/owner/);
    await expect(as("Olivia").mutation(api.loans.cancel, { loanId })).rejects.toThrow(/borrower/);

    await as("Olivia").mutation(api.loans.approve, { loanId });
    await expect(as("Ben").mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/owner/);
    await as("Olivia").mutation(api.loans.markReturned, { loanId });
    expect((await as("Ben").query(api.loans.myRequests, {}))[0].status).toBe("returned");
  });

  it("refuses to approve overlapping loans", async () => {
    const { as, toolId } = await setup();
    const first = await as("Ben").mutation(api.loans.request, {
      toolId,
      startDate: today(),
      endDate: inDays(3),
    });
    const second = await as("Sam").mutation(api.loans.request, {
      toolId,
      startDate: inDays(2),
      endDate: inDays(4),
    });
    await as("Olivia").mutation(api.loans.approve, { loanId: first });
    await expect(as("Olivia").mutation(api.loans.approve, { loanId: second })).rejects.toThrow(
      /overlap/,
    );
  });

  it("each user only sees loans they are part of; admin sees all", async () => {
    const { as, toolId } = await setup();
    await as("Ben").mutation(api.loans.request, { toolId, startDate: today(), endDate: today() });
    expect(await as("Sam").query(api.loans.myRequests, {})).toHaveLength(0);
    expect(await as("Sam").query(api.loans.incoming, {})).toHaveLength(0);
    expect(await as("Olivia").query(api.loans.incoming, {})).toHaveLength(1);
    await expect(as("Sam").query(api.loans.all, {})).rejects.toThrow(/Admins only/);
    expect(await as("Ada").query(api.loans.all, {})).toHaveLength(1);
  });

  it("only admins mark trusted lenders, and role cannot be self-assigned", async () => {
    const { t, as, ids } = await setup();
    await expect(
      as("Ben").mutation(api.users.setTrustedLender, { userId: ids.Ben, trusted: true }),
    ).rejects.toThrow(/Admins only/);
    await as("Ada").mutation(api.users.setTrustedLender, { userId: ids.Olivia, trusted: true });
    expect((await t.run((ctx) => ctx.db.get(ids.Olivia)))?.trustedLender).toBe(true);
    // Re-storing never changes role.
    await as("Ben").mutation(api.users.store, {});
    expect((await as("Ben").query(api.users.me, {}))?.role).toBe("user");
  });
});

describe("Convex -> n8n webhook delivery", () => {
  it("sends a signed, minimal payload to the recipient only", async () => {
    vi.useFakeTimers();
    const calls: Array<{ body: string; headers: Record<string, string> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        calls.push({ body: init.body as string, headers: init.headers as Record<string, string> });
        return new Response("ok", { status: 200 });
      }),
    );
    const { t, as, toolId } = await setup();
    const loanId = await as("Ben").mutation(api.loans.request, {
      toolId,
      startDate: today(),
      endDate: inDays(1),
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(calls).toHaveLength(1);
    const { body, headers } = calls[0];
    const verdict = await verifySignature({
      secret: OUTBOUND,
      rawBody: body,
      timestamp: headers[TIMESTAMP_HEADER],
      signature: headers[SIGNATURE_HEADER],
    });
    expect(verdict.ok).toBe(true);

    const payload = JSON.parse(body);
    expect(payload.loan).toMatchObject({ id: loanId, status: "pending", toolName: "Cordless drill" });
    expect(payload.recipient).toEqual({
      party: "owner",
      name: "Olivia",
      email: "olivia@example.test",
    });
    expect(body).not.toContain("ben@example.test");

    const deliveries = await t.run((ctx) => ctx.db.query("webhookDeliveries").collect());
    expect(deliveries[0]).toMatchObject({ status: "delivered", attempts: 1 });
  });

  it("retries with backoff and records a visible failure", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const { t, as, toolId } = await setup();
    await as("Ben").mutation(api.loans.request, { toolId, startDate: today(), endDate: today() });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(5);
    const [delivery] = await t.run((ctx) => ctx.db.query("webhookDeliveries").collect());
    expect(delivery).toMatchObject({ status: "failed", attempts: 5, lastError: "n8n responded 503" });
  });
});

describe("n8n -> Convex HTTP endpoints", () => {
  async function post(t: ReturnType<typeof convexTest>, path: string, payload: unknown, secret = INBOUND) {
    const body = JSON.stringify(payload);
    return t.fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await signRequest(secret, body)) },
      body,
    });
  }

  async function overdueLoan() {
    const ctx = await setup();
    const loanId = await ctx.t.run((db) =>
      db.db.insert("loans", {
        toolId: ctx.toolId,
        ownerId: ctx.ids.Olivia,
        borrowerId: ctx.ids.Ben,
        startDate: inDays(-5),
        endDate: inDays(-2),
        status: "approved",
      }),
    );
    return { ...ctx, loanId };
  }

  it("rejects unsigned or wrongly signed requests", async () => {
    const { t } = await setup();
    const unsigned = await t.fetch("/automation/overdue-loans", { method: "POST", body: "{}" });
    expect(unsigned.status).toBe(401);
    const wrong = await post(t, "/automation/overdue-loans", {}, "not-the-secret");
    expect(wrong.status).toBe(401);
  });

  it("lists overdue loans with only the fields a reminder needs", async () => {
    const { t, loanId } = await overdueLoan();
    const res = await post(t, "/automation/overdue-loans", {});
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.loans).toEqual([
      {
        loanId,
        idempotencyKey: overdueReminderKey(loanId, today()),
        toolName: "Cordless drill",
        endDate: inDays(-2),
        daysOverdue: 2,
        borrower: { name: "Ben", email: "ben@example.test" },
      },
    ]);
  });

  it("records a reminder once, however many times it is retried", async () => {
    const { t, loanId } = await overdueLoan();
    const event = {
      idempotencyKey: overdueReminderKey(loanId, today()),
      loanId,
      kind: "overdue_reminder",
      outcome: "sent",
      channel: "mock-email",
    };
    const first = await post(t, "/automation/events", event);
    const second = await post(t, "/automation/events", event);
    const third = await post(t, "/automation/events", event);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(third.status).toBe(200);
    const firstBody = await first.json();
    expect((await second.json()).eventId).toBe(firstBody.eventId);

    const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(events).toHaveLength(1);

    // Already reminded today -> not listed again.
    const listed = await (await post(t, "/automation/overdue-loans", {})).json();
    expect(listed.loans).toEqual([]);

    // The activity shows up on the borrower's loan.
    const view = await t.withIdentity(identity("Ben")).query(api.loans.myRequests, {});
    expect(view[0].activity[0]).toMatchObject({ kind: "overdue_reminder", outcome: "sent" });
  });

  it("upgrades a failure to success but never the reverse", async () => {
    const { t, loanId } = await overdueLoan();
    const base = {
      idempotencyKey: overdueReminderKey(loanId, today()),
      loanId,
      kind: "overdue_reminder",
      channel: "mock-email",
    };
    expect((await post(t, "/automation/events", { ...base, outcome: "failed" })).status).toBe(201);
    expect((await post(t, "/automation/events", { ...base, outcome: "sent" })).status).toBe(200);
    expect((await post(t, "/automation/events", { ...base, outcome: "failed" })).status).toBe(409);
  });

  it("rejects keys that point at a different loan", async () => {
    const { t, loanId } = await overdueLoan();
    const res = await post(t, "/automation/events", {
      idempotencyKey: overdueReminderKey("someOtherLoan", today()),
      loanId,
      kind: "overdue_reminder",
      outcome: "sent",
      channel: "mock-email",
    });
    expect(res.status).toBe(400);
  });

});
