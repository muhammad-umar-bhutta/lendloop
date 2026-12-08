import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  automationKind,
  automationOutcome,
  category,
  condition,
  deliveryStatus,
  loanStatus,
  role,
} from "./lib/validators";

export default defineSchema({
  users: defineTable({
    /** Clerk identity token identifier (issuer + subject); never shown in UI. */
    tokenIdentifier: v.string(),
    name: v.string(),
    /** Only used to address notifications; never returned to other users. */
    email: v.optional(v.string()),
    role,
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    /** Soft delete so loan history keeps its tool reference. */
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_removed", ["removedAt"]),

  loans: defineTable({
    toolId: v.id("tools"),
    /** Denormalised from the tool so RBAC checks need no extra read. */
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    note: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  /**
   * Outbox for Convex -> n8n webhook calls. One row per loan event; the
   * sender retries with backoff and the row shows whether it got through.
   */
  webhookDeliveries: defineTable({
    loanId: v.id("loans"),
    event: v.string(),
    status: deliveryStatus,
    attempts: v.number(),
    lastError: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
  }).index("by_loan", ["loanId"]),

  /**
   * Results that n8n writes back (notification sent, reminder sent...).
   * `idempotencyKey` is unique per logical event so retries never duplicate.
   */
  automationEvents: defineTable({
    idempotencyKey: v.string(),
    loanId: v.id("loans"),
    kind: automationKind,
    outcome: automationOutcome,
    channel: v.string(),
    detail: v.optional(v.string()),
    occurredAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),
});
