"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { toIsoDate } from "@convex/lib/domain";
import { useState, type FormEvent } from "react";
import { useSafeMutation } from "@/lib/useSafeMutation";
import { Button, ErrorText, Field, inputClass } from "./ui";

export function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const [today] = useState(() => toIsoDate(Date.now()));
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [note, setNote] = useState("");
  const { run, pending, error } = useSafeMutation(api.loans.request);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await run({ toolId, startDate, endDate, note: note || undefined })) onDone();
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <input
            type="date"
            className={inputClass}
            min={today}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            required
          />
        </Field>
        <Field label="Until">
          <input
            type="date"
            className={inputClass}
            min={startDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            required
          />
        </Field>
      </div>
      <Field label="Note for the owner (optional)">
        <input
          className={inputClass}
          maxLength={280}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What it's for, pickup time…"
        />
      </Field>
      <ErrorText message={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send request"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
