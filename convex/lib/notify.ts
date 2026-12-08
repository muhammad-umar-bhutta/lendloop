/**
 * Pure rules for outbound notifications: who is told about a loan change,
 * what (minimal) payload goes to n8n, and how failed deliveries back off.
 */
import type { LoanStatus } from "./domain";

export type Party = "owner" | "borrower";

/**
 * Exactly one party is notified per event, and it is always the party that
 * did NOT cause the change (the owner learns of new requests and
 * cancellations; the borrower learns of decisions and return confirmations).
 */
export function recipientFor(status: LoanStatus): Party {
  switch (status) {
    case "pending":
    case "cancelled":
      return "owner";
    case "approved":
    case "declined":
    case "returned":
      return "borrower";
  }
}

export type NotificationPayload = {
  idempotencyKey: string;
  event: string;
  loan: {
    id: string;
    status: LoanStatus;
    toolName: string;
    startDate: string;
    endDate: string;
  };
  recipient: { party: Party; name: string; email: string | null };
  occurredAt: string;
};

export const MAX_DELIVERY_ATTEMPTS = 5;
const BASE_DELAY_MS = 5_000;
const MAX_DELAY_MS = 10 * 60_000;

/** Exponential backoff: 5s, 10s, 20s, 40s ... capped at 10 minutes. */
export function retryDelayMs(attempt: number): number {
  return Math.min(BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1), MAX_DELAY_MS);
}

export function shouldRetry(attempt: number): boolean {
  return attempt < MAX_DELIVERY_ATTEMPTS;
}
