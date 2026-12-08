/**
 * Role-based access rules, written as pure functions so they are unit
 * tested on their own and called by every Convex mutation/query before it
 * touches data. The UI may hide buttons, but these checks are the source of
 * truth.
 */
import type { LoanStatus, Role } from "./domain";

export type Actor = { userId: string; role: Role };
export type ToolRef = { ownerId: string; removedAt?: number };
export type LoanRef = { ownerId: string; borrowerId: string; status: LoanStatus };

export type Decision = { allowed: true } | { allowed: false; reason: string };

const allow: Decision = { allowed: true };
const deny = (reason: string): Decision => ({ allowed: false, reason });

export const isAdmin = (actor: Actor): boolean => actor.role === "admin";

/** Edit fields of a listing: owners only. Admins moderate by removing. */
export function canEditTool(actor: Actor, tool: ToolRef): Decision {
  if (tool.removedAt) return deny("This listing was removed.");
  return tool.ownerId === actor.userId
    ? allow
    : deny("You can only edit your own listings.");
}

/** Remove a listing: its owner, or any admin. */
export function canRemoveTool(actor: Actor, tool: ToolRef): Decision {
  if (tool.removedAt) return deny("This listing was already removed.");
  return tool.ownerId === actor.userId || isAdmin(actor)
    ? allow
    : deny("You can only remove your own listings.");
}

export function canRequestTool(actor: Actor, tool: ToolRef): Decision {
  if (tool.removedAt) return deny("This listing is no longer available.");
  return tool.ownerId === actor.userId
    ? deny("You cannot borrow your own tool.")
    : allow;
}

export type LoanAction = "approve" | "decline" | "cancel" | "markReturned";

/** Which party may perform each loan action, and from which status. */
const LOAN_ACTION_RULES: Record<
  LoanAction,
  { party: "owner" | "borrower"; from: LoanStatus }
> = {
  approve: { party: "owner", from: "pending" },
  decline: { party: "owner", from: "pending" },
  cancel: { party: "borrower", from: "pending" },
  markReturned: { party: "owner", from: "approved" },
};

export function canActOnLoan(
  actor: Actor,
  loan: LoanRef,
  action: LoanAction,
): Decision {
  const rule = LOAN_ACTION_RULES[action];
  const partyId = rule.party === "owner" ? loan.ownerId : loan.borrowerId;
  if (partyId !== actor.userId) {
    return deny(
      rule.party === "owner"
        ? "Only the tool's owner can do that."
        : "Only the borrower can do that.",
    );
  }
  if (loan.status !== rule.from) {
    return deny(`This request is ${loan.status}, not ${rule.from}.`);
  }
  return allow;
}

/** A loan is visible to its two parties and to admins. */
export function canViewLoan(actor: Actor, loan: LoanRef): Decision {
  return loan.ownerId === actor.userId ||
    loan.borrowerId === actor.userId ||
    isAdmin(actor)
    ? allow
    : deny("You are not part of this loan.");
}

export function requireAdminDecision(actor: Actor): Decision {
  return isAdmin(actor) ? allow : deny("Admins only.");
}
