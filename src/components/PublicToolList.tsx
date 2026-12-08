"use client";

import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@convex/lib/domain";
import { useQuery } from "convex/react";
import { Empty, Loading } from "./ui";

/** Read-only, anonymous list: tool name and category only. */
export function PublicToolList() {
  const tools = useQuery(api.tools.listPublic);
  if (tools === undefined) return <Loading />;
  if (tools.length === 0) return <Empty>Nothing listed yet. Be the first to lend something.</Empty>;

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool, i) => (
        <li
          key={`${tool.name}-${i}`}
          className="flex items-center justify-between rounded-2xl border border-line bg-card px-4 py-3"
        >
          <span className="font-medium">{tool.name}</span>
          <span className="text-xs text-muted">{CATEGORY_LABELS[tool.category]}</span>
        </li>
      ))}
    </ul>
  );
}
