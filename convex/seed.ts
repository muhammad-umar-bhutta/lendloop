/**
 * Demo data for local development: `npx convex run seed:demo`.
 * Internal only, so it cannot be called from a browser. Safe to re-run.
 */
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { toIsoDate } from "./lib/domain";
import { emitLoanEvent } from "./lib/loanEvents";

const DAY = 86_400_000;
const DEMO_ISSUER = "demo";

async function demoUser(ctx: MutationCtx, name: string): Promise<Id<"users">> {
  const tokenIdentifier = `${DEMO_ISSUER}|${name.toLowerCase()}`;
  const existing = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
    .unique();
  if (existing) return existing._id;
  return await ctx.db.insert("users", {
    tokenIdentifier,
    name,
    email: `${name.split(" ")[0].toLowerCase()}@example.com`,
    role: "user",
    trustedLender: false,
  });
}

export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const olivia = await demoUser(ctx, "Olivia Hart");
    const ben = await demoUser(ctx, "Ben Okafor");
    const sam = await demoUser(ctx, "Sam Rivera");

    const existing = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", olivia))
      .first();
    if (existing) return "Demo data already present.";

    const drill = await ctx.db.insert("tools", {
      ownerId: olivia,
      name: "Cordless drill",
      category: "power_tools",
      condition: "good",
      description: "18V with two batteries and a bit set.",
    });
    await ctx.db.insert("tools", {
      ownerId: olivia,
      name: "Hedge trimmer",
      category: "garden",
      condition: "fair",
      description: "Electric, 50cm blade.",
    });
    const tent = await ctx.db.insert("tools", {
      ownerId: sam,
      name: "4-person tent",
      category: "camping",
      condition: "new",
      description: "Pops up in five minutes.",
    });
    await ctx.db.insert("tools", {
      ownerId: ben,
      name: "Stand mixer",
      category: "kitchen",
      condition: "good",
      description: "Dough hook included.",
    });

    const now = Date.now();
    // Overdue loan: picked up by the daily reminder workflow.
    await ctx.db.insert("loans", {
      toolId: tent,
      ownerId: sam,
      borrowerId: ben,
      startDate: toIsoDate(now - 6 * DAY),
      endDate: toIsoDate(now - 2 * DAY),
      status: "approved",
      decidedAt: now - 7 * DAY,
    });
    // Pending request: goes through the same event path as the UI, so it
    // triggers the request-notification webhook.
    const pending = await ctx.db.insert("loans", {
      toolId: drill,
      ownerId: olivia,
      borrowerId: ben,
      startDate: toIsoDate(now + DAY),
      endDate: toIsoDate(now + 3 * DAY),
      status: "pending",
      note: "For putting up shelves on Saturday.",
    });
    await emitLoanEvent(ctx, pending, "loan.requested");
    return "Seeded 3 users, 4 tools, 1 overdue loan and 1 pending request.";
  },
});

/**
 * Demo helper: a seeded neighbour requests a seeded tool through the same
 * event path as the UI, so the n8n notification workflow can be shown
 * without signing in. `npx convex run seed:demoRequest`
 */
export const demoRequest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const sam = await demoUser(ctx, "Sam Rivera");
    const tool = (await ctx.db.query("tools").collect()).find(
      (t) => t.ownerId !== sam && !t.removedAt,
    );
    if (!tool) return "Run seed:demo first.";
    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: sam,
      startDate: toIsoDate(now + 2 * DAY),
      endDate: toIsoDate(now + 4 * DAY),
      status: "pending",
    });
    await emitLoanEvent(ctx, loanId, "loan.requested");
    return `Sam requested the ${tool.name} (loan ${loanId}).`;
  },
});
