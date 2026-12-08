/**
 * Idempotency for automation write-backs.
 *
 * Every write that n8n sends back to Convex carries an idempotency key. The
 * key is derived deterministically from what the write is about (not from a
 * random per-attempt id), so a retried HTTP call, a re-run execution or a
 * replayed workflow all produce the same key and the write lands once.
 *
 * The Convex mutation that stores the write looks the key up on a unique
 * index inside the same transaction, which Convex runs serialisably, so the
 * check-then-insert cannot race.
 */
import type { AutomationKind } from "./domain";

const KEY_PATTERN = /^[a-z_]+:[A-Za-z0-9_-]+:[A-Za-z0-9_.-]+$/;
export const MAX_KEY_LENGTH = 200;

/** One overdue reminder per loan per calendar day. */
export function overdueReminderKey(loanId: string, asOfDate: string): string {
  return `overdue_reminder:${loanId}:${asOfDate}`;
}

/** One notification per loan status change (the delivery id is unique). */
export function requestNotificationKey(deliveryId: string): string {
  return `request_notification:${deliveryId}:v1`;
}

export function isValidKey(key: string): boolean {
  return key.length <= MAX_KEY_LENGTH && KEY_PATTERN.test(key);
}

/** The key's prefix must match the kind of event it records. */
export function keyMatchesKind(key: string, kind: AutomationKind): boolean {
  return key.startsWith(`${kind}:`);
}

export type StoredWrite = { loanId: string; kind: string; outcome: string };

export type WriteDecision = "insert" | "duplicate" | "upgrade" | "conflict";

/**
 * Decides what to do with an incoming write given whatever is already stored
 * under the same key:
 *  - nothing stored        -> insert
 *  - same write stored     -> duplicate (safe retry, return the stored one)
 *  - "failed" stored, now "sent" for the same loan/kind
 *                          -> upgrade (a later re-run succeeded)
 *  - anything else         -> conflict (a bug or tampering; reject loudly)
 */
export function decideWrite(
  existing: StoredWrite | null,
  incoming: StoredWrite,
): WriteDecision {
  if (!existing) return "insert";
  if (existing.loanId !== incoming.loanId || existing.kind !== incoming.kind) {
    return "conflict";
  }
  if (existing.outcome === incoming.outcome) return "duplicate";
  if (existing.outcome === "failed" && incoming.outcome === "sent") {
    return "upgrade";
  }
  return "conflict";
}
