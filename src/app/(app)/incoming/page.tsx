"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { LoanList } from "@/components/LoanList";
import { PageHeader } from "@/components/ui";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  return (
    <>
      <PageHeader title="Incoming requests" subtitle="Neighbours asking to borrow your tools." />
      <LoanList loans={loans} perspective="owner" empty="No requests for your tools yet." />
    </>
  );
}
