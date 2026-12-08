/** Convex validators built from the shared domain constants (single source). */
import { v, type VLiteral } from "convex/values";
import {
  AUTOMATION_KINDS,
  AUTOMATION_OUTCOMES,
  CATEGORIES,
  CONDITIONS,
  LOAN_STATUSES,
  ROLES,
} from "./domain";

/** `v.union(v.literal(...), ...)` from a const tuple, keeping literal types. */
function literals<const T extends readonly [string, string, ...string[]]>(values: T) {
  const members = values.map((value) => v.literal(value)) as unknown as {
    -readonly [K in keyof T]: VLiteral<T[K], "required">;
  };
  return v.union(...members);
}

export const category = literals(CATEGORIES);
export const condition = literals(CONDITIONS);
export const loanStatus = literals(LOAN_STATUSES);
export const role = literals(ROLES);
export const automationKind = literals(AUTOMATION_KINDS);
export const automationOutcome = literals(AUTOMATION_OUTCOMES);
export const deliveryStatus = v.union(
  v.literal("pending"),
  v.literal("delivered"),
  v.literal("failed"),
);
