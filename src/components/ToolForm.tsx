"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITIONS,
  CONDITION_LABELS,
  LIMITS,
  type Category,
  type Condition,
} from "@convex/lib/domain";
import { useState, type FormEvent } from "react";
import { useSafeMutation } from "@/lib/useSafeMutation";
import { Button, ErrorText, Field, inputClass } from "./ui";

export type ToolDraft = {
  name: string;
  category: Category;
  condition: Condition;
  description: string;
};

const EMPTY: ToolDraft = { name: "", category: "power_tools", condition: "good", description: "" };

/** Create a listing, or edit one when `toolId` is given. */
export function ToolForm({
  toolId,
  initial = EMPTY,
  onDone,
}: {
  toolId?: Id<"tools">;
  initial?: ToolDraft;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState<ToolDraft>(initial);
  const create = useSafeMutation(api.tools.create);
  const update = useSafeMutation(api.tools.update);
  const active = toolId ? update : create;

  const set = <K extends keyof ToolDraft>(key: K, value: ToolDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = toolId ? await update.run({ toolId, ...draft }) : await create.run(draft);
    if (ok) {
      if (!toolId) setDraft(EMPTY);
      onDone();
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name">
          <input
            className={inputClass}
            value={draft.name}
            maxLength={LIMITS.toolName}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Cordless drill"
            required
          />
        </Field>
        <Field label="Category">
          <select
            className={inputClass}
            value={draft.category}
            onChange={(e) => set("category", e.target.value as Category)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Condition">
          <select
            className={inputClass}
            value={draft.condition}
            onChange={(e) => set("condition", e.target.value as Condition)}
          >
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Short description">
        <textarea
          className={`${inputClass} h-20 py-2`}
          value={draft.description}
          maxLength={LIMITS.description}
          onChange={(e) => set("description", e.target.value)}
          placeholder="18V, two batteries, comes with a bit set."
        />
      </Field>
      <ErrorText message={active.error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={active.pending}>
          {toolId ? "Save changes" : "List tool"}
        </Button>
        {toolId && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
