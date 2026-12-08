"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORIES, CATEGORY_LABELS, CONDITION_LABELS, type Category } from "@convex/lib/domain";
import { useQuery } from "convex/react";
import { useState } from "react";
import { RequestForm } from "@/components/RequestForm";
import { Badge, Button, Card, Empty, Loading, PageHeader } from "@/components/ui";

export default function ToolsPage() {
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const [requesting, setRequesting] = useState<Id<"tools"> | null>(null);
  const tools = useQuery(api.tools.list, { category });

  return (
    <>
      <PageHeader title="All tools" subtitle="Everything your neighbours are lending." />
      <div className="mb-6 flex flex-wrap gap-2">
        {[undefined, ...CATEGORIES].map((c) => (
          <button
            key={c ?? "all"}
            onClick={() => setCategory(c)}
            className={`rounded-full border px-3 py-1 text-sm ${
              category === c
                ? "border-accent bg-accent-soft text-accent"
                : "border-line text-muted hover:text-ink"
            }`}
          >
            {c ? CATEGORY_LABELS[c] : "All"}
          </button>
        ))}
      </div>

      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {tools.map((tool) => (
            <Card key={tool._id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{tool.name}</h3>
                  <p className="text-sm text-muted">
                    {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
                  </p>
                </div>
                <Badge tone={tool.availability === "available" ? "good" : "warn"}>
                  {tool.availability === "available" ? "Available" : "On loan"}
                </Badge>
              </div>
              {tool.description && <p className="mt-3 text-sm">{tool.description}</p>}
              <div className="mt-4 flex items-center justify-between gap-2 text-sm text-muted">
                <span className="flex items-center gap-2">
                  {tool.isMine ? "Your listing" : `Lent by ${tool.ownerName}`}
                  {tool.ownerTrusted && <Badge tone="good">Trusted Lender</Badge>}
                </span>
                {!tool.isMine && requesting !== tool._id && (
                  <Button variant="secondary" onClick={() => setRequesting(tool._id)}>
                    Request
                  </Button>
                )}
              </div>
              {requesting === tool._id && (
                <RequestForm toolId={tool._id} onDone={() => setRequesting(null)} />
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
