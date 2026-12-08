import { describe, expect, it } from "vitest";
import {
  canTransition,
  isOverdue,
  rangesOverlap,
  toolAvailability,
  validateLoanRange,
} from "../convex/lib/domain";
import { recipientFor, retryDelayMs, shouldRetry } from "../convex/lib/notify";
import { activityLabel, relativeTime } from "../src/lib/format";

const TODAY = "2026-12-09";

describe("loan ranges", () => {
  it("validates requested windows", () => {
    expect(validateLoanRange("2026-12-09", "2026-12-12", TODAY)).toBeNull();
    expect(validateLoanRange("2026-12-08", "2026-12-12", TODAY)).toBe("starts_in_past");
    expect(validateLoanRange("2026-12-12", "2026-12-10", TODAY)).toBe("end_before_start");
    expect(validateLoanRange("2026-02-30", "2026-03-01", TODAY)).toBe("invalid_date");
    expect(validateLoanRange("2026-12-09", "2027-01-20", TODAY)).toBe("too_long");
    expect(validateLoanRange("2027-06-01", "2027-06-02", TODAY)).toBe("too_far_ahead");
  });

  it("detects overlaps inclusively", () => {
    const a = { startDate: "2026-12-10", endDate: "2026-12-12" };
    expect(rangesOverlap(a, { startDate: "2026-12-12", endDate: "2026-12-14" })).toBe(true);
    expect(rangesOverlap(a, { startDate: "2026-12-13", endDate: "2026-12-14" })).toBe(false);
  });

  it("only approved loans past their end date are overdue", () => {
    expect(isOverdue({ status: "approved", endDate: "2026-12-08" }, TODAY)).toBe(true);
    expect(isOverdue({ status: "approved", endDate: TODAY }, TODAY)).toBe(false);
    expect(isOverdue({ status: "returned", endDate: "2026-12-01" }, TODAY)).toBe(false);
  });

  it("availability reflects started, approved loans", () => {
    expect(toolAvailability([], TODAY)).toBe("available");
    expect(toolAvailability([{ status: "approved", startDate: "2026-12-20" }], TODAY)).toBe(
      "available",
    );
    expect(toolAvailability([{ status: "approved", startDate: TODAY }], TODAY)).toBe("on_loan");
  });

  it("enforces the status machine", () => {
    expect(canTransition("pending", "approved")).toBe(true);
    expect(canTransition("approved", "returned")).toBe(true);
    expect(canTransition("declined", "approved")).toBe(false);
    expect(canTransition("returned", "approved")).toBe(false);
  });
});

describe("notifications", () => {
  it("tells the party that did not act", () => {
    expect(recipientFor("pending")).toBe("owner");
    expect(recipientFor("cancelled")).toBe("owner");
    expect(recipientFor("approved")).toBe("borrower");
    expect(recipientFor("declined")).toBe("borrower");
    expect(recipientFor("returned")).toBe("borrower");
  });

  it("backs off exponentially with a cap and a retry limit", () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([5000, 10000, 20000, 40000]);
    expect(retryDelayMs(20)).toBe(600000);
    expect(shouldRetry(4)).toBe(true);
    expect(shouldRetry(5)).toBe(false);
  });
});

describe("activity labels", () => {
  const now = Date.UTC(2026, 11, 9, 12);
  it("reads like a person wrote it", () => {
    expect(relativeTime(now - 2 * 86_400_000, now)).toBe("2 days ago");
    expect(relativeTime(now - 10_000, now)).toBe("just now");
    expect(
      activityLabel({ kind: "overdue_reminder", outcome: "sent", at: now - 2 * 86_400_000 }, now),
    ).toBe("Reminder sent 2 days ago");
  });
});
