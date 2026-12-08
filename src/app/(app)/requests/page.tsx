"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { LoanList } from "@/components/LoanList";
import { PageHeader } from "@/components/ui";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <>
      <PageHeader title="My requests" subtitle="Things you asked to borrow." />
      <LoanList loans={loans} perspective="borrower" empty="You have not requested anything yet." />
    </>
  );
}
