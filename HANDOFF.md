# LendLoop: handoff

Local repo only (`main`, no remote). Nothing was pushed, no GitHub repo or
service account was created, no application email was written or sent.

## What's done

- **App**: Next.js 16 App Router + TypeScript, public page (name, tagline,
  available tools as name + category only, Clerk sign-in button), signed-in
  views: All tools (category filter, availability, request form), My
  listings (create/edit/remove), My requests (cancel), Incoming
  (approve/decline/mark returned), Admin (remove any listing, all loans,
  Trusted Lender toggle). Activity line per loan ("Reminder sent 2 days ago").
- **Convex**: schema, RBAC rules as pure functions checked in every function,
  loan status machine, overlap check, outbox + signed webhook delivery with
  5 retries and visible failure, HMAC-verified HTTP endpoints for n8n,
  idempotent write-backs, demo seed.
- **n8n 3.6** via `docker-compose.yml`: request-notification workflow,
  daily overdue-reminder workflow, error workflow. JSON generated from
  `n8n/src/` by `npm run n8n:build`; no secrets in it.
- **Docs**: `README.md` (setup, env vars, architecture, security and data
  minimisation), `PRODUCTION.md` (what I'd change).
- 10 small local commits, plain messages, no AI/co-author lines.

## What's verified (run on this machine, 9 Dec 2026)

| Command / check | Result |
| --- | --- |
| `npm test` | 6 files, **71 tests passed** (HMAC, RBAC, idempotency, domain, n8n-snippet interop, Convex integration via convex-test) |
| `npm run lint` | clean |
| `npm run typecheck` (app + convex) | clean |
| `npm run build` | success (exit 0) |
| `npm run n8n:check` | workflow JSON up to date, no secret patterns |
| `npx convex dev` (anonymous local backend, no account) | functions + indexes pushed |
| Signed `POST /automation/overdue-loans` | 200, minimal fields; unsigned / tampered → 401 |
| Same write-back sent 3x | 201 then 200 `duplicate` x2, one row stored; overdue list then empty |
| `npx convex run seed:demoRequest` with n8n running | Convex → n8n webhook verified, `[mock-email] to=o***@example.com ...` logged, write-back stored (`request_notification`, sent) |
| Overdue workflow run twice (`n8n execute`) | run 1: reminder sent + `created`; run 2: nothing to send |
| Tampered webhook to n8n | 401 `invalid signature` |
| Webhook while n8n was down | Convex retried 5x, delivery marked `failed` with the error |
| Forced bad write-back (unknown loan) | n8n retried 3x, then error workflow logged `[lendloop-automation-failure]` with node + execution URL |
| Browser: `/` | renders with live Convex data (on-loan tool hidden); `/tools` signed out → redirects to Clerk sign-in |

**Not verified end to end**: signing in and using the signed-in screens in a
browser. That needs a Clerk account (see below). The same functions are
covered by the convex-test integration tests with real identities.

## What needs your accounts

1. **Clerk (required for sign-in to reach Convex).** `npx clerk@latest init
   --accountless` already wrote temporary dev keys to `.env.local` (git
   ignored) and `CLERK_JWT_ISSUER_DOMAIN` is set on the local Convex. To
   finish: run `npx clerk@latest auth login` (claims this app) or create an
   app at dashboard.clerk.com, then **Integrations → Convex → Activate**.
   If you create a new app instead, put its keys in `.env.local` and run
   `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev`.
   Then sign in once and `npx convex run users:promoteToAdmin '{"email":"you@..."}'`.
2. **Convex (optional).** Local anonymous deployment works with no account.
   For a hosted demo: `npx convex login`, `npx convex deploy`, set the same
   env vars on the cloud deployment, and set `CONVEX_SITE_URL` in
   `n8n/.env` to the `.convex.site` URL.
3. **GitHub.** Create an empty repo, then
   `git remote add origin <url> && git push -u origin main`. `.env.local`,
   `n8n/.env`, `.clerk/` and `.convex/` are git-ignored.

## How to demo (about 5 minutes)

```bash
npx convex dev                 # terminal 1 (local backend)
npm run dev                    # terminal 2, http://localhost:3000
docker compose up -d && ./n8n/import.sh
npx convex run seed:demo       # only on a fresh backend
```

1. Show `/` signed out: name, tagline, tool list without owners.
2. Sign in, list a tool, request someone's tool from a second browser
   profile, approve it, mark returned. Point at the activity line on the
   card updating live.
3. `npx convex run seed:demoRequest` and `docker compose logs n8n | grep
   mock-email`: the masked mock email and the write-back.
4. Run the overdue workflow twice (command in README) and show the second
   run sends nothing.
5. Open `n8n/workflows/*.json` and grep for secrets: only `$env` references.
6. `npm test` to finish.

Local secrets already generated: `n8n/.env` holds the two HMAC secrets and
the n8n encryption key, matching what is set on the local Convex. The n8n
UI asks you to create a local owner login the first time you open it; I did
not do that.

## Five talking points for the interview

1. **Authorisation lives next to the data.** Every Convex function resolves
   the caller and asks a pure rule in `convex/lib/rbac.ts`; the UI only hides
   buttons. Rules are tested as a table (role × action × status) and again
   through the real functions with convex-test. Admins moderate by removal,
   not impersonation, and role can only be granted by an internal function.
2. **Outbox instead of fire-and-forget.** The loan change and its webhook
   row commit in one transaction; a scheduled action delivers it with
   backoff and marks it failed after five tries, which the UI shows. No lost
   events, no events for rolled-back changes.
3. **HMAC both ways, done carefully.** Separate secret per direction,
   timestamp inside the signed string, five-minute replay window, raw-body
   verification, constant-time compare, fail closed on a missing secret.
   The n8n Code-node snippet is unit tested against the Convex Web Crypto
   implementation so the two can't drift.
4. **Idempotency keys come from meaning, not randomness.** `overdue_reminder:
   <loan>:<day>` makes retries, re-runs and replays land once; the decision
   table (insert / duplicate / upgrade failed→sent / conflict) is explicit,
   and keys are bound to the loan so a valid signature can't write onto
   another loan.
5. **Data minimisation and honest trade-offs.** Each payload carries only
   what its job needs (public list: name + category; webhook: only the
   recipient; logs mask emails; executions pruned after 7 days). The known
   trade-off is `$env` access in n8n Code nodes; in production I'd move to
   external secrets, Postgres + queue mode, real alerting and pagination
   (`PRODUCTION.md`).
