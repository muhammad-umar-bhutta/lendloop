import { Show, SignInButton } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { PublicToolList } from "@/components/PublicToolList";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-12 px-5 py-16 sm:py-24">
      <section className="flex flex-col items-start gap-5">
        <span className="rounded-full border border-line px-3 py-1 text-xs font-medium text-muted">
          Neighbourhood tool library
        </span>
        <h1 className="font-display text-5xl font-semibold tracking-tight sm:text-6xl">LendLoop</h1>
        <p className="max-w-xl text-xl text-muted">Borrow what you need. Lend what you don&apos;t.</p>
        <Suspense>
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="h-11 rounded-full bg-accent px-6 text-sm font-medium text-paper hover:opacity-90">
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link
              href="/tools"
              className="inline-flex h-11 items-center rounded-full bg-accent px-6 text-sm font-medium text-paper hover:opacity-90"
            >
              Open your board
            </Link>
          </Show>
        </Suspense>
      </section>

      <section>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted">
          Available right now
        </h2>
        <PublicToolList />
      </section>
    </main>
  );
}
