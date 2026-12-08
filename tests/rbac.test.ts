import { describe, expect, it } from "vitest";
import {
  canActOnLoan,
  canEditTool,
  canRemoveTool,
  canRequestTool,
  canViewLoan,
  requireAdminDecision,
  type Actor,
  type LoanAction,
  type LoanRef,
} from "../convex/lib/rbac";

const owner: Actor = { userId: "owner", role: "user" };
const borrower: Actor = { userId: "borrower", role: "user" };
const stranger: Actor = { userId: "stranger", role: "user" };
const admin: Actor = { userId: "admin", role: "admin" };

const tool = { ownerId: "owner" };
const removedTool = { ownerId: "owner", removedAt: 1 };
const loan = (status: LoanRef["status"]): LoanRef => ({
  ownerId: "owner",
  borrowerId: "borrower",
  status,
});

describe("tool rules", () => {
  it("only the owner edits a listing; admins cannot edit, only remove", () => {
    expect(canEditTool(owner, tool).allowed).toBe(true);
    expect(canEditTool(stranger, tool).allowed).toBe(false);
    expect(canEditTool(admin, tool).allowed).toBe(false);
  });

  it("owner or admin removes a listing, nobody else", () => {
    expect(canRemoveTool(owner, tool).allowed).toBe(true);
    expect(canRemoveTool(admin, tool).allowed).toBe(true);
    expect(canRemoveTool(stranger, tool).allowed).toBe(false);
  });

  it("removed listings cannot be edited, removed again or requested", () => {
    expect(canEditTool(owner, removedTool).allowed).toBe(false);
    expect(canRemoveTool(admin, removedTool).allowed).toBe(false);
    expect(canRequestTool(borrower, removedTool).allowed).toBe(false);
  });

  it("you cannot borrow your own tool", () => {
    expect(canRequestTool(owner, tool).allowed).toBe(false);
    expect(canRequestTool(borrower, tool).allowed).toBe(true);
  });
});

describe("loan rules", () => {
  const cases: Array<[LoanAction, LoanRef["status"], Actor, boolean]> = [
    ["approve", "pending", owner, true],
    ["approve", "pending", borrower, false],
    ["approve", "pending", stranger, false],
    ["approve", "pending", admin, false],
    ["approve", "declined", owner, false],
    ["decline", "pending", owner, true],
    ["decline", "approved", owner, false],
    ["cancel", "pending", borrower, true],
    ["cancel", "pending", owner, false],
    ["cancel", "approved", borrower, false],
    ["markReturned", "approved", owner, true],
    ["markReturned", "approved", borrower, false],
    ["markReturned", "pending", owner, false],
    ["markReturned", "returned", owner, false],
  ];

  it.each(cases)("%s on a %s loan by %o -> %s", (action, status, actor, expected) => {
    expect(canActOnLoan(actor, loan(status), action).allowed).toBe(expected);
  });

  it("explains why an action was denied", () => {
    const decision = canActOnLoan(stranger, loan("pending"), "approve");
    expect(decision).toEqual({ allowed: false, reason: "Only the tool's owner can do that." });
  });

  it("loans are visible to both parties and admins only", () => {
    expect(canViewLoan(owner, loan("pending")).allowed).toBe(true);
    expect(canViewLoan(borrower, loan("pending")).allowed).toBe(true);
    expect(canViewLoan(admin, loan("pending")).allowed).toBe(true);
    expect(canViewLoan(stranger, loan("pending")).allowed).toBe(false);
  });
});

describe("admin rules", () => {
  it("only admins pass the admin gate", () => {
    expect(requireAdminDecision(admin).allowed).toBe(true);
    expect(requireAdminDecision(owner).allowed).toBe(false);
  });
});
