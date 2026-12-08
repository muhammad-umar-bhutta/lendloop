/**
 * Domain constants and pure helpers shared by the Convex backend and the
 * Next.js UI. No Convex imports here so the UI and tests can use it freely.
 */

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "sports",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  sports: "Sports",
  other: "Other",
};

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_LABELS: Record<Condition, string> = {
  new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Well used",
};

export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "cancelled",
  "returned",
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const AUTOMATION_KINDS = [
  "request_notification",
  "overdue_reminder",
] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];

export const AUTOMATION_OUTCOMES = ["sent", "failed"] as const;
export type AutomationOutcome = (typeof AUTOMATION_OUTCOMES)[number];

export const LIMITS = {
  toolName: 80,
  description: 500,
  /** Longest loan anyone can request, in days. */
  maxLoanDays: 30,
  /** How far ahead a request may start, in days. */
  maxLeadDays: 90,
} as const;

/** Status transitions a loan may take. Anything else is rejected. */
export const LOAN_TRANSITIONS: Record<LoanStatus, readonly LoanStatus[]> = {
  pending: ["approved", "declined", "cancelled"],
  approved: ["returned"],
  declined: [],
  cancelled: [],
  returned: [],
};

export function canTransition(from: LoanStatus, to: LoanStatus): boolean {
  return LOAN_TRANSITIONS[from].includes(to);
}

// ---------------------------------------------------------------------------
// Dates. Loans use calendar dates ("YYYY-MM-DD", UTC) so ranges compare as
// plain strings and never drift with time zones.
// ---------------------------------------------------------------------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && toIsoDate(parsed.getTime()) === value;
}

export function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

export type RangeError =
  | "invalid_date"
  | "end_before_start"
  | "starts_in_past"
  | "too_long"
  | "too_far_ahead";

/** Validates a requested borrow window against today's date. */
export function validateLoanRange(
  startDate: string,
  endDate: string,
  today: string,
): RangeError | null {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) return "invalid_date";
  if (endDate < startDate) return "end_before_start";
  if (startDate < today) return "starts_in_past";
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) return "too_long";
  if (daysBetween(today, startDate) > LIMITS.maxLeadDays) return "too_far_ahead";
  return null;
}

export function isOverdue(
  loan: { status: LoanStatus; endDate: string },
  today: string,
): boolean {
  return loan.status === "approved" && loan.endDate < today;
}

export type Availability = "available" | "on_loan";

/** A tool is on loan when an approved, unreturned loan has already started. */
export function toolAvailability(
  activeLoans: ReadonlyArray<{ status: LoanStatus; startDate: string }>,
  today: string,
): Availability {
  return activeLoans.some((l) => l.status === "approved" && l.startDate <= today)
    ? "on_loan"
    : "available";
}
