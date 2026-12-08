/**
 * Internal functions behind the n8n-facing HTTP endpoints (see http.ts).
 * Nothing here is callable from a browser.
 */
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween, toIsoDate } from "./lib/domain";
import {
  decideWrite,
  isValidKey,
  keyMatchesKind,
  overdueReminderKey,
  type WriteDecision,
} from "./lib/idempotency";
import { automationKind, automationOutcome } from "./lib/validators";

const OVERDUE_BATCH = 200;

/**
 * Approved, unreturned loans whose end date has passed and which have not
 * already had a successful reminder today. Returns only what a reminder
 * needs: the borrower's first name and email, the tool name and dates.
 */
export const overdueLoans = internalQuery({
  args: {},
  handler: async (ctx): Promise<OverdueLoans> => {
    const asOf = toIsoDate(Date.now());
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", asOf))
      .take(OVERDUE_BATCH);

    const rows = await Promise.all(
      loans.map(async (loan) => {
        const idempotencyKey = overdueReminderKey(loan._id, asOf);
        const already = await ctx.db
          .query("automationEvents")
          .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
          .unique();
        if (already?.outcome === "sent") return null;

        const [tool, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.borrowerId),
        ]);
        return {
          loanId: loan._id,
          idempotencyKey,
          toolName: tool?.name ?? "a tool",
          endDate: loan.endDate,
          daysOverdue: daysBetween(loan.endDate, asOf),
          borrower: {
            name: borrower?.name.split(" ")[0] ?? "Neighbour",
            email: borrower?.email ?? null,
          },
        };
      }),
    );
    return { asOf, loans: rows.filter((r) => r !== null) };
  },
});

export type OverdueLoans = {
  asOf: string;
  loans: Array<{
    loanId: string;
    idempotencyKey: string;
    toolName: string;
    endDate: string;
    daysOverdue: number;
    borrower: { name: string; email: string | null };
  }>;
};

export type RecordEventResult =
  | { status: "created" | "duplicate" | "upgraded"; eventId: string }
  | { status: "conflict" | "invalid"; message: string };

/**
 * Idempotent write-back from n8n. The same idempotency key always maps to
 * one row, so retries and re-runs are safe.
 */
export const recordEvent = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    kind: automationKind,
    outcome: automationOutcome,
    channel: v.string(),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<RecordEventResult> => {
    if (!isValidKey(args.idempotencyKey) || !keyMatchesKind(args.idempotencyKey, args.kind)) {
      return { status: "invalid", message: "Malformed idempotency key." };
    }
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId || !(await ctx.db.get(loanId))) {
      return { status: "invalid", message: "Unknown loan." };
    }
    // The key must point at this loan, so a valid signature for one loan
    // cannot be replayed to write activity onto another.
    const ref = args.idempotencyKey.split(":")[1];
    const belongs =
      args.kind === "overdue_reminder"
        ? ref === loanId
        : await (async () => {
            const deliveryId = ctx.db.normalizeId("webhookDeliveries", ref);
            const delivery = deliveryId ? await ctx.db.get(deliveryId) : null;
            return delivery?.loanId === loanId;
          })();
    if (!belongs) {
      return { status: "invalid", message: "Key does not belong to this loan." };
    }

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    const decision: WriteDecision = decideWrite(existing, {
      loanId,
      kind: args.kind,
      outcome: args.outcome,
    });

    const fields = {
      outcome: args.outcome,
      channel: args.channel.slice(0, 40),
      detail: args.detail?.slice(0, 200),
      occurredAt: Date.now(),
    };
    switch (decision) {
      case "insert": {
        const eventId = await ctx.db.insert("automationEvents", {
          idempotencyKey: args.idempotencyKey,
          loanId,
          kind: args.kind,
          ...fields,
        });
        return { status: "created", eventId };
      }
      case "upgrade":
        await ctx.db.patch(existing!._id, fields);
        return { status: "upgraded", eventId: existing!._id };
      case "duplicate":
        return { status: "duplicate", eventId: existing!._id };
      case "conflict":
        return { status: "conflict", message: "Key already used for a different event." };
    }
  },
});
