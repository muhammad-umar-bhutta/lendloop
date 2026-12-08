/**
 * Convex -> n8n: delivers loan events to the n8n "request notification"
 * webhook as HMAC-signed JSON, retrying with backoff. Delivery state lives
 * in the `webhookDeliveries` outbox so failures are visible in the app.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { automationEnv } from "./lib/env";
import { signRequest } from "./lib/hmac";
import { requestNotificationKey } from "./lib/idempotency";
import {
  recipientFor,
  retryDelayMs,
  shouldRetry,
  type NotificationPayload,
} from "./lib/notify";

const REQUEST_TIMEOUT_MS = 10_000;

/** Builds the minimal payload, or null if there is nothing left to send. */
export const payloadFor = internalQuery({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: async (ctx, { deliveryId }): Promise<NotificationPayload | null> => {
    const delivery = await ctx.db.get(deliveryId);
    if (!delivery || delivery.status !== "pending") return null;
    const loan = await ctx.db.get(delivery.loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);

    const party = recipientFor(loan.status);
    const recipient = await ctx.db.get(party === "owner" ? loan.ownerId : loan.borrowerId);
    return {
      idempotencyKey: requestNotificationKey(deliveryId),
      event: delivery.event,
      loan: {
        id: loan._id,
        status: loan.status,
        toolName: tool?.name ?? "a tool",
        startDate: loan.startDate,
        endDate: loan.endDate,
      },
      // Only the person being notified; the other party's details stay home.
      recipient: {
        party,
        name: recipient?.name.split(" ")[0] ?? "Neighbour",
        email: recipient?.email ?? null,
      },
      occurredAt: new Date(delivery._creationTime).toISOString(),
    };
  },
});

export const recordResult = internalMutation({
  args: {
    deliveryId: v.id("webhookDeliveries"),
    ok: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { deliveryId, ok, error }): Promise<void> => {
    const delivery = await ctx.db.get(deliveryId);
    if (!delivery || delivery.status !== "pending") return;
    const attempts = delivery.attempts + 1;

    if (ok) {
      await ctx.db.patch(deliveryId, { status: "delivered", attempts, deliveredAt: Date.now() });
      return;
    }
    if (shouldRetry(attempts)) {
      await ctx.db.patch(deliveryId, { attempts, lastError: error });
      await ctx.scheduler.runAfter(retryDelayMs(attempts), internal.notifications.deliver, {
        deliveryId,
      });
      return;
    }
    // Out of retries: leave a visible failed row for the UI and admin view.
    console.error(`Webhook delivery ${deliveryId} failed after ${attempts} attempts: ${error}`);
    await ctx.db.patch(deliveryId, { status: "failed", attempts, lastError: error });
  },
});

export const deliver = internalAction({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: async (ctx, { deliveryId }): Promise<void> => {
    const payload = await ctx.runQuery(internal.notifications.payloadFor, { deliveryId });
    if (!payload) return;

    const url = automationEnv.loanEventsWebhookUrl();
    const secret = automationEnv.outboundSecret();
    if (!url || !secret) {
      await ctx.runMutation(internal.notifications.recordResult, {
        deliveryId,
        ok: false,
        error: "Automation is not configured (webhook URL or secret missing).",
      });
      return;
    }

    const body = JSON.stringify(payload);
    let error: string | undefined;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": payload.idempotencyKey,
          ...(await signRequest(secret, body)),
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) error = `n8n responded ${response.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await ctx.runMutation(internal.notifications.recordResult, {
      deliveryId,
      ok: !error,
      error,
    });
  },
});
