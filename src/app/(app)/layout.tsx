import { auth } from "@clerk/nextjs/server";
import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { Loading } from "@/components/ui";

/**
 * Signed-in area. Clerk redirects anonymous visitors to sign-in here, but
 * this is only a UX guard: every Convex function re-checks identity and
 * role on its own.
 */
async function Protected({ children }: { children: ReactNode }) {
  await auth.protect();
  return <AppShell>{children}</AppShell>;
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="p-10">
          <Loading />
        </div>
      }
    >
      <Protected>{children}</Protected>
    </Suspense>
  );
}
