"use client";

import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@convex/lib/domain";
import { useQuery } from "convex/react";
import { LoanList } from "@/components/LoanList";
import { Badge, Button, Card, Empty, ErrorText, Loading, PageHeader } from "@/components/ui";
import { useSafeMutation } from "@/lib/useSafeMutation";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">{title}</h2>
      {children}
    </section>
  );
}

function AdminConsole() {
  const users = useQuery(api.users.listForAdmin);
  const tools = useQuery(api.tools.list, {});
  const loans = useQuery(api.loans.all);
  const trust = useSafeMutation(api.users.setTrustedLender);
  const remove = useSafeMutation(api.tools.remove);

  return (
    <>
      <Section title="Lenders">
        <ErrorText message={trust.error} />
        {users === undefined ? (
          <Loading />
        ) : (
          <Card className="divide-y divide-line p-0">
            {users.map((u) => (
              <div key={u._id} className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="flex items-center gap-2">
                  {u.name}
                  {u.role === "admin" && <Badge>Admin</Badge>}
                  {u.trustedLender && <Badge tone="good">Trusted Lender</Badge>}
                </span>
                <Button
                  variant="secondary"
                  disabled={trust.pending}
                  onClick={() => trust.run({ userId: u._id, trusted: !u.trustedLender })}
                >
                  {u.trustedLender ? "Remove trust" : "Mark trusted"}
                </Button>
              </div>
            ))}
          </Card>
        )}
      </Section>

      <Section title="All listings">
        <ErrorText message={remove.error} />
        {tools === undefined ? (
          <Loading />
        ) : tools.length === 0 ? (
          <Empty>No listings.</Empty>
        ) : (
          <Card className="divide-y divide-line p-0">
            {tools.map((t) => (
              <div key={t._id} className="flex items-center justify-between gap-3 px-5 py-3">
                <span>
                  <span className="font-medium">{t.name}</span>{" "}
                  <span className="text-sm text-muted">
                    · {CATEGORY_LABELS[t.category]} · {t.ownerName}
                  </span>
                </span>
                <Button
                  variant="danger"
                  disabled={remove.pending}
                  onClick={() => {
                    if (confirm(`Remove "${t.name}" from LendLoop?`)) void remove.run({ toolId: t._id });
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
          </Card>
        )}
      </Section>

      <Section title="All loans">
        <LoanList loans={loans} perspective="admin" empty="No loans yet." />
      </Section>
    </>
  );
}

export default function AdminPage() {
  const me = useQuery(api.users.me);
  return (
    <>
      <PageHeader title="Admin" subtitle="Moderate listings, review loans, recognise good lenders." />
      {me === undefined ? (
        <Loading />
      ) : me?.role !== "admin" ? (
        <Empty>Admins only.</Empty>
      ) : (
        <AdminConsole />
      )}
    </>
  );
}
