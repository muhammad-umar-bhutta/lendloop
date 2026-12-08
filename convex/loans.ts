import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { enforce, invalid, notFound, requireViewer, toActor } from "./lib/auth";
import {
  canTransition,
  isOverdue,
  rangesOverlap,
  toIsoDate,
  validateLoanRange,
  type LoanStatus,
  type RangeError,
} from "./lib/domain";
import { emitLoanEvent } from "./lib/loanEvents";
import {
  canActOnLoan,
  canRequestTool,
  requireAdminDecision,
  type LoanAction,
} from "./lib/rbac";

const RANGE_MESSAGES: Record<RangeError, string> = {
  invalid_date: "Dates must be valid calendar dates.",
  end_before_start: "The end date must be on or after the start date.",
  starts_in_past: "The start date cannot be in the past.",
  too_long: "Loans can last at most 30 days.",
  too_far_ahead: "Requests can start at most 90 days from today.",
};

const NOTE_MAX = 280;

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) notFound("Tool");
    enforce(canRequestTool(toActor(viewer), tool));

    const rangeError = validateLoanRange(args.startDate, args.endDate, toIsoDate(Date.now()));
    if (rangeError) invalid(RANGE_MESSAGES[rangeError]);

    const note = args.note?.trim();
    if (note && note.length > NOTE_MAX) invalid(`Notes must be ${NOTE_MAX} characters or fewer.`);

    const openOfMine = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
      .filter((q) => q.eq(q.field("borrowerId"), viewer._id))
      .first();
    if (openOfMine) invalid("You already have a pending request for this tool.");

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      note: note || undefined,
    });
    await emitLoanEvent(ctx, loanId, "loan.requested");
    return loanId;
  },
});

const ACTION_TARGET: Record<LoanAction, LoanStatus> = {
  approve: "approved",
  decline: "declined",
  cancel: "cancelled",
  markReturned: "returned",
};

function loanActionMutation(action: LoanAction) {
  return mutation({
    args: { loanId: v.id("loans") },
    handler: async (ctx, { loanId }) => {
      const viewer = await requireViewer(ctx);
      const loan = await ctx.db.get(loanId);
      if (!loan) notFound("Request");
      enforce(canActOnLoan(toActor(viewer), loan, action));

      const to = ACTION_TARGET[action];
      if (!canTransition(loan.status, to)) invalid(`Cannot move from ${loan.status} to ${to}.`);

      if (action === "approve") {
        const approved = await ctx.db
          .query("loans")
          .withIndex("by_tool_status", (q) => q.eq("toolId", loan.toolId).eq("status", "approved"))
          .take(50);
        if (approved.some((other) => rangesOverlap(other, loan))) {
          invalid("These dates overlap a loan you already approved.");
        }
      }

      const now = Date.now();
      await ctx.db.patch(loanId, {
        status: to,
        ...(action === "markReturned" ? { returnedAt: now } : { decidedAt: now }),
      });
      await emitLoanEvent(ctx, loanId, "loan.status_changed");
    },
  });
}

export const approve = loanActionMutation("approve");
export const decline = loanActionMutation("decline");
export const cancel = loanActionMutation("cancel");
export const markReturned = loanActionMutation("markReturned");

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

export type ActivityItem = {
  kind: "request_notification" | "overdue_reminder";
  outcome: "sent" | "failed";
  at: number;
};

async function latestActivity(ctx: QueryCtx, loanId: Id<"loans">): Promise<ActivityItem[]> {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(5);
  return events.map((e) => ({ kind: e.kind, outcome: e.outcome, at: e.occurredAt }));
}

async function deliveryState(ctx: QueryCtx, loanId: Id<"loans">) {
  const last = await ctx.db
    .query("webhookDeliveries")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .first();
  return last ? { status: last.status, attempts: last.attempts } : null;
}

async function firstName(ctx: QueryCtx, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  return user?.name.split(" ")[0] ?? "Neighbour";
}

async function toLoanView(ctx: QueryCtx, loan: Doc<"loans">, today: string) {
  const tool = await ctx.db.get(loan.toolId);
  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    toolName: tool?.name ?? "Removed tool",
    toolRemoved: !tool || Boolean(tool.removedAt),
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    note: loan.note ?? null,
    overdue: isOverdue(loan, today),
    ownerName: await firstName(ctx, loan.ownerId),
    borrowerName: await firstName(ctx, loan.borrowerId),
    activity: await latestActivity(ctx, loan._id),
    delivery: await deliveryState(ctx, loan._id),
  };
}

export type LoanView = Awaited<ReturnType<typeof toLoanView>>;

/** Requests the viewer made as a borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const today = toIsoDate(Date.now());
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => toLoanView(ctx, l, today)));
  },
});

/** Requests other people made for the viewer's tools. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const today = toIsoDate(Date.now());
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => toLoanView(ctx, l, today)));
  },
});

/** Admin: every loan in the neighbourhood. */
export const all = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    enforce(requireAdminDecision(toActor(viewer)));
    const today = toIsoDate(Date.now());
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(loans.map((l) => toLoanView(ctx, l, today)));
  },
});
