import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { enforce, getViewer, notFound, requireViewer, toActor } from "./lib/auth";
import { requireAdminDecision } from "./lib/rbac";

/**
 * Called by the client after Clerk sign-in. Creates or refreshes the user row
 * from the verified identity. Role is never taken from the client.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const name =
      identity.name ??
      identity.givenName ??
      identity.email?.split("@")[0] ??
      "Neighbour";
    const existing = await getViewer(ctx);
    if (existing) {
      if (existing.name !== name || existing.email !== identity.email) {
        await ctx.db.patch(existing._id, { name, email: identity.email });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email: identity.email,
      role: "user",
      trustedLender: false,
    });
  },
});

/** The viewer's own profile (null when signed out or not yet stored). */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    return {
      _id: viewer._id,
      name: viewer.name,
      role: viewer.role,
      trustedLender: viewer.trustedLender,
    };
  },
});

/** Admin: everyone with a listing or loan, for the trusted-lender switch. */
export const listForAdmin = query({
  args: {},
  handler: async (ctx) => {
    enforce(requireAdminDecision(toActor(await requireViewer(ctx))));
    const users = await ctx.db.query("users").take(500);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    enforce(requireAdminDecision(toActor(await requireViewer(ctx))));
    const user = await ctx.db.get(userId);
    if (!user) notFound("User");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/**
 * Grants the admin role. Internal only: it can be run by someone with deploy
 * access (`npx convex run users:promoteToAdmin '{"email":"..."}'`), never by
 * a browser client.
 */
export const promoteToAdmin = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const users = await ctx.db.query("users").take(1000);
    const user = users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (!user) notFound("User with that email");
    await ctx.db.patch(user._id, { role: "admin" });
    return user._id;
  },
});
