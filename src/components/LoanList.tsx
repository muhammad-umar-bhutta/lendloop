"use client";

import type { LoanView } from "@convex/loans";
import { LoanCard, type Perspective } from "./LoanCard";
import { Empty, Loading } from "./ui";

export function LoanList({
  loans,
  perspective,
  empty,
}: {
  loans: LoanView[] | undefined;
  perspective: Perspective;
  empty: string;
}) {
  if (loans === undefined) return <Loading />;
  if (loans.length === 0) return <Empty>{empty}</Empty>;
  return (
    <div className="flex flex-col gap-3">
      {loans.map((loan) => (
        <LoanCard key={loan._id} loan={loan} perspective={perspective} />
      ))}
    </div>
  );
}
