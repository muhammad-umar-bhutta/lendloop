import { describe, expect, it } from "vitest";
import {
  decideWrite,
  isValidKey,
  keyMatchesKind,
  overdueReminderKey,
  requestNotificationKey,
} from "../convex/lib/idempotency";

describe("idempotency keys", () => {
  it("are deterministic per loan and day, so re-runs reuse them", () => {
    expect(overdueReminderKey("loan1", "2026-12-09")).toBe(
      overdueReminderKey("loan1", "2026-12-09"),
    );
    expect(overdueReminderKey("loan1", "2026-12-09")).not.toBe(
      overdueReminderKey("loan1", "2026-12-10"),
    );
    expect(overdueReminderKey("loan1", "2026-12-09")).not.toBe(
      overdueReminderKey("loan2", "2026-12-09"),
    );
  });

  it("validate shape and kind", () => {
    const reminder = overdueReminderKey("k57abc", "2026-12-09");
    const notice = requestNotificationKey("j97xyz");
    expect(isValidKey(reminder)).toBe(true);
    expect(isValidKey(notice)).toBe(true);
    expect(keyMatchesKind(reminder, "overdue_reminder")).toBe(true);
    expect(keyMatchesKind(reminder, "request_notification")).toBe(false);
    expect(isValidKey("no spaces allowed: x:y")).toBe(false);
    expect(isValidKey("")).toBe(false);
    expect(isValidKey(`a:b:${"x".repeat(300)}`)).toBe(false);
  });
});

describe("decideWrite", () => {
  const sent = { loanId: "l1", kind: "overdue_reminder", outcome: "sent" };
  const failed = { ...sent, outcome: "failed" };

  it("inserts the first write", () => {
    expect(decideWrite(null, sent)).toBe("insert");
  });

  it("treats an identical retry as a duplicate (no second row)", () => {
    expect(decideWrite(sent, sent)).toBe("duplicate");
    expect(decideWrite(failed, failed)).toBe("duplicate");
  });

  it("lets a later success replace an earlier failure", () => {
    expect(decideWrite(failed, sent)).toBe("upgrade");
  });

  it("never downgrades a success to a failure", () => {
    expect(decideWrite(sent, failed)).toBe("conflict");
  });

  it("flags a key reused for a different loan or kind", () => {
    expect(decideWrite(sent, { ...sent, loanId: "l2" })).toBe("conflict");
    expect(decideWrite(sent, { ...sent, kind: "request_notification" })).toBe("conflict");
  });
});
