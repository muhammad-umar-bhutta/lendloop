import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { enforce, invalid, notFound, requireViewer, toActor } from "./lib/auth";
import {
  LIMITS,
  toIsoDate,
  toolAvailability,
  type Availability,
} from "./lib/domain";
import { emitLoanEvent } from "./lib/loanEvents";
import { canEditTool, canRemoveTool } from "./lib/rbac";
import { category, condition } from "./lib/validators";

async function availabilityOf(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  today: string,
): Promise<Availability> {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(20);
  return toolAvailability(approved, today);
}

async function activeTools(ctx: QueryCtx): Promise<Doc<"tools">[]> {
  return await ctx.db
    .query("tools")
    .withIndex("by_removed", (q) => q.eq("removedAt", undefined))
    .order("desc")
    .take(500);
}

function cleanText(value: string, field: string, max: number, required = true) {
  const trimmed = value.trim();
  if (required && !trimmed) invalid(`${field} is required.`);
  if (trimmed.length > max) invalid(`${field} must be ${max} characters or fewer.`);
  return trimmed;
}

/**
 * Public, unauthenticated list for the landing page. Data minimisation:
 * only the tool name and category leave the backend; no owner, no
 * description, no ids that could be joined to people.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const today = toIsoDate(Date.now());
    const tools = await activeTools(ctx);
    const rows = await Promise.all(
      tools.map(async (t) => ({
        name: t.name,
        category: t.category,
        available: (await availabilityOf(ctx, t._id, today)) === "available",
      })),
    );
    return rows.filter((r) => r.available).map(({ name, category }) => ({ name, category }));
  },
});

/** Signed-in browse view: every live listing with its availability. */
export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const today = toIsoDate(Date.now());
    const tools = (await activeTools(ctx)).filter(
      (t) => !args.category || t.category === args.category,
    );
    return await Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          availability: await availabilityOf(ctx, t._id, today),
          isMine: t.ownerId === viewer._id,
          // First name only: enough to recognise a neighbour, nothing more.
          ownerName: owner?.name.split(" ")[0] ?? "Neighbour",
          ownerTrusted: owner?.trustedLender ?? false,
        };
      }),
    );
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const today = toIsoDate(Date.now());
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .take(200);
    const live = tools.filter((t) => !t.removedAt);
    return await Promise.all(
      live.map(async (t) => {
        const pending = await ctx.db
          .query("loans")
          .withIndex("by_tool_status", (q) => q.eq("toolId", t._id).eq("status", "pending"))
          .take(50);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          availability: await availabilityOf(ctx, t._id, today),
          pendingRequests: pending.length,
        };
      }),
    );
  },
});

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    return await ctx.db.insert("tools", {
      ownerId: viewer._id,
      name: cleanText(args.name, "Name", LIMITS.toolName),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, "Description", LIMITS.description, false),
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) notFound("Tool");
    enforce(canEditTool(toActor(viewer), tool));
    await ctx.db.patch(toolId, {
      name: cleanText(fields.name, "Name", LIMITS.toolName),
      category: fields.category,
      condition: fields.condition,
      description: cleanText(fields.description, "Description", LIMITS.description, false),
    });
  },
});

/**
 * Owner removes their own listing, or an admin moderates any listing.
 * Open requests are declined (and their borrowers notified) so nobody waits
 * on a tool that no longer exists.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const viewer = await requireViewer(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) notFound("Tool");
    enforce(canRemoveTool(toActor(viewer), tool));

    const now = Date.now();
    await ctx.db.patch(toolId, { removedAt: now, removedBy: viewer._id });
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(100);
    for (const loan of pending) {
      await ctx.db.patch(loan._id, { status: "declined", decidedAt: now });
      await emitLoanEvent(ctx, loan._id, "loan.status_changed");
    }
  },
});
