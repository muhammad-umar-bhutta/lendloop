/**
 * Single entry point for "something happened to a loan". Writes an outbox
 * row and schedules the signed webhook to n8n. Because the outbox row is
 * written in the same transaction as the loan change, an event is never lost
 * and never sent for a change that rolled back.
 */
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const LOAN_EVENTS = ["loan.requested", "loan.status_changed"] as const;
export type LoanEvent = (typeof LOAN_EVENTS)[number];

export async function emitLoanEvent(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: LoanEvent,
): Promise<Id<"webhookDeliveries">> {
  const deliveryId = await ctx.db.insert("webhookDeliveries", {
    loanId,
    event,
    status: "pending",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { deliveryId });
  return deliveryId;
}
