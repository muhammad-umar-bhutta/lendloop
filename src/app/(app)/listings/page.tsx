"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@convex/lib/domain";
import { useQuery } from "convex/react";
import { useState } from "react";
import { ToolForm } from "@/components/ToolForm";
import { Badge, Button, Card, Empty, ErrorText, Loading, PageHeader } from "@/components/ui";
import { useSafeMutation } from "@/lib/useSafeMutation";

export default function ListingsPage() {
  const tools = useQuery(api.tools.mine);
  const [editing, setEditing] = useState<Id<"tools"> | null>(null);
  const remove = useSafeMutation(api.tools.remove);

  return (
    <>
      <PageHeader title="My listings" subtitle="Tools you are lending to the neighbourhood." />
      <Card className="mb-8">
        <h2 className="mb-4 font-semibold">List a tool</h2>
        <ToolForm onDone={() => undefined} />
      </Card>

      <ErrorText message={remove.error} />
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You have not listed anything yet.</Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {tools.map((tool) => (
            <Card key={tool._id}>
              {editing === tool._id ? (
                <ToolForm
                  toolId={tool._id}
                  initial={{
                    name: tool.name,
                    category: tool.category,
                    condition: tool.condition,
                    description: tool.description,
                  }}
                  onDone={() => setEditing(null)}
                />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{tool.name}</h3>
                    <p className="text-sm text-muted">
                      {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {tool.pendingRequests > 0 && (
                      <Badge tone="warn">{tool.pendingRequests} pending</Badge>
                    )}
                    <Badge tone={tool.availability === "available" ? "good" : "neutral"}>
                      {tool.availability === "available" ? "Available" : "On loan"}
                    </Badge>
                    <Button variant="secondary" onClick={() => setEditing(tool._id)}>
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      disabled={remove.pending}
                      onClick={() => {
                        if (confirm(`Remove "${tool.name}"? Pending requests will be declined.`)) {
                          void remove.run({ toolId: tool._id });
                        }
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
