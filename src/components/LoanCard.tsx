"use client";

import { api } from "@convex/_generated/api";
import type { LoanView } from "@convex/loans";
import type { LoanStatus } from "@convex/lib/domain";
import { activityLabel, formatRange } from "@/lib/format";
import { useSafeMutation } from "@/lib/useSafeMutation";
import { Badge, Button, Card, ErrorText } from "./ui";

export type Perspective = "borrower" | "owner" | "admin";

const STATUS: Record<LoanStatus, { label: string; tone: "neutral" | "good" | "warn" }> = {
  pending: { label: "Pending", tone: "neutral" },
  approved: { label: "On loan", tone: "good" },
  declined: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  returned: { label: "Returned", tone: "neutral" },
};

function LoanActions({ loan, perspective }: { loan: LoanView; perspective: Perspective }) {
  const approve = useSafeMutation(api.loans.approve);
  const decline = useSafeMutation(api.loans.decline);
  const cancel = useSafeMutation(api.loans.cancel);
  const returned = useSafeMutation(api.loans.markReturned);
  const busy = approve.pending || decline.pending || cancel.pending || returned.pending;
  const error = approve.error ?? decline.error ?? cancel.error ?? returned.error;
  const args = { loanId: loan._id };

  let buttons = null;
  if (perspective === "owner" && loan.status === "pending") {
    buttons = (
      <>
        <Button disabled={busy} onClick={() => approve.run(args)}>
          Approve
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => decline.run(args)}>
          Decline
        </Button>
      </>
    );
  } else if (perspective === "owner" && loan.status === "approved") {
    buttons = (
      <Button variant="secondary" disabled={busy} onClick={() => returned.run(args)}>
        Mark returned
      </Button>
    );
  } else if (perspective === "borrower" && loan.status === "pending") {
    buttons = (
      <Button variant="ghost" disabled={busy} onClick={() => cancel.run(args)}>
        Cancel request
      </Button>
    );
  }
  if (!buttons) return null;
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">{buttons}</div>
      <ErrorText message={error} />
    </div>
  );
}

export function LoanCard({ loan, perspective }: { loan: LoanView; perspective: Perspective }) {
  const status = STATUS[loan.status];
  const who =
    perspective === "borrower"
      ? `From ${loan.ownerName}`
      : perspective === "owner"
        ? `Requested by ${loan.borrowerName}`
        : `${loan.borrowerName} borrowing from ${loan.ownerName}`;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{loan.toolName}</h3>
            <Badge tone={status.tone}>{status.label}</Badge>
            {loan.overdue && <Badge tone="warn">Overdue</Badge>}
          </div>
          <p className="text-sm text-muted">
            {formatRange(loan.startDate, loan.endDate)} · {who}
          </p>
          {loan.note && <p className="text-sm">&ldquo;{loan.note}&rdquo;</p>}
        </div>
        {perspective !== "admin" && <LoanActions loan={loan} perspective={perspective} />}
      </div>
      <ActivityStrip loan={loan} />
    </Card>
  );
}

/** Bonus: recent automation activity, e.g. "Reminder sent 2 days ago". */
function ActivityStrip({ loan }: { loan: LoanView }) {
  const items = loan.activity.slice(0, 3);
  const deliveryFailed = loan.delivery?.status === "failed";
  if (items.length === 0 && !deliveryFailed) return null;
  return (
    <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-muted">
      {items.map((item) => (
        <li key={`${item.kind}-${item.at}`} className={item.outcome === "failed" ? "text-warn" : ""}>
          {activityLabel(item)}
        </li>
      ))}
      {deliveryFailed && (
        <li className="text-warn">Automation could not be reached ({loan.delivery?.attempts} tries)</li>
      )}
    </ul>
  );
}
