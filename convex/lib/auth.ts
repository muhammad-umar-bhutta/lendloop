/**
 * Resolves the signed-in Clerk identity to a LendLoop user row and turns
 * RBAC decisions into thrown errors. Every public function goes through
 * here, so there is exactly one place where "who is calling" is decided.
 */
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { Actor, Decision } from "./rbac";

export async function getViewer(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

/** Throws unless the caller is signed in and has a user row. */
export async function requireViewer(ctx: QueryCtx): Promise<Doc<"users">> {
  const viewer = await getViewer(ctx);
  if (!viewer) {
    throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in first." });
  }
  return viewer;
}

export function toActor(user: Doc<"users">): Actor {
  return { userId: user._id, role: user.role };
}

/** Throws a FORBIDDEN error when an RBAC decision denies the action. */
export function enforce(decision: Decision): void {
  if (!decision.allowed) {
    throw new ConvexError({ code: "FORBIDDEN", message: decision.reason });
  }
}

export function invalid(message: string): never {
  throw new ConvexError({ code: "INVALID", message });
}

export function notFound(what: string): never {
  throw new ConvexError({ code: "NOT_FOUND", message: `${what} not found.` });
}
