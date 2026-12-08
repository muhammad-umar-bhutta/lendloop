import { ConvexError } from "convex/values";

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "2 days ago", "yesterday", "just now". */
export function relativeTime(at: number, now: number = Date.now()): string {
  const diff = at - now;
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return "just now";
}

const dateFmt = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function formatRange(startDate: string, endDate: string): string {
  const start = dateFmt.format(new Date(`${startDate}T00:00:00Z`));
  const end = dateFmt.format(new Date(`${endDate}T00:00:00Z`));
  return start === end ? start : `${start} – ${end}`;
}

const ACTIVITY_LABELS = {
  request_notification: { sent: "Notification sent", failed: "Notification failed" },
  overdue_reminder: { sent: "Reminder sent", failed: "Reminder failed" },
} as const;

export function activityLabel(
  item: { kind: keyof typeof ACTIVITY_LABELS; outcome: "sent" | "failed"; at: number },
  now: number = Date.now(),
): string {
  return `${ACTIVITY_LABELS[item.kind][item.outcome]} ${relativeTime(item.at, now)}`;
}

/** Human message from a Convex error, without leaking stack traces. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string;
    return typeof data === "string" ? data : (data.message ?? "Something went wrong.");
  }
  return "Something went wrong. Please try again.";
}
