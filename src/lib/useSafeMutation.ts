"use client";

import { useMutation } from "convex/react";
import type { FunctionReference } from "convex/server";
import { useCallback, useState } from "react";
import { errorMessage } from "./format";

/**
 * Wraps a Convex mutation with pending + error state so every form and
 * button reports failures the same way.
 */
export function useSafeMutation<M extends FunctionReference<"mutation">>(ref: M) {
  const mutate = useMutation(ref);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (args: M["_args"]): Promise<boolean> => {
      setPending(true);
      setError(null);
      try {
        await mutate(args);
        return true;
      } catch (e) {
        setError(errorMessage(e));
        return false;
      } finally {
        setPending(false);
      }
    },
    [mutate],
  );

  return { run, pending, error };
}
