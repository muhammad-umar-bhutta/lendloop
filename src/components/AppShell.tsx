"use client";

import { UserButton } from "@clerk/nextjs";
import { api } from "@convex/_generated/api";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Badge, Loading } from "./ui";

const NAV = [
  { href: "/tools", label: "All tools" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming" },
] as const;

/** Creates/refreshes the viewer's user row once Convex has the Clerk token. */
function useEnsureUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  useEffect(() => {
    if (isAuthenticated) void store();
  }, [isAuthenticated, store]);
  return useQuery(api.users.me, isAuthenticated ? {} : "skip");
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useEnsureUser();
  const nav = me?.role === "admin" ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col px-5 py-6">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <Link href="/" className="font-display text-2xl font-semibold tracking-tight">
          LendLoop
        </Link>
        <div className="flex items-center gap-3">
          {me?.trustedLender && <Badge tone="good">Trusted Lender</Badge>}
          {me?.role === "admin" && <Badge>Admin</Badge>}
          <UserButton />
        </div>
        <nav className="flex w-full gap-1 overflow-x-auto border-b border-line">
          {nav.map((item) => {
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                  active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main>
        {isLoading || (isAuthenticated && me === undefined) ? (
          <Loading />
        ) : !isAuthenticated ? (
          <p className="text-sm text-warn">
            Signed in with Clerk, but Convex did not accept the session. Check that the Clerk
            Convex integration is enabled and CLERK_JWT_ISSUER_DOMAIN is set (see README).
          </p>
        ) : me === null ? (
          <Loading />
        ) : (
          children
        )}
      </main>
    </div>
  );
}
