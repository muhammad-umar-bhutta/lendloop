# LendLoop

> Borrow what you need. Lend what you don't.

A neighbourhood tool-lending board. Neighbours list tools, request to borrow
them for a date range, and owners approve, decline and mark loans returned.
Two n8n workflows handle the automation: one notifies people when a request
is made or changes status, and one sends a daily reminder for overdue loans
and writes the result back to the app.

**Stack:** Next.js 16 (App Router, TypeScript) · Clerk (auth) · Convex
(database and backend logic) · n8n 3.6 (self-hosted with Docker Compose).

## Contents

1. [Features](#features)
2. [Architecture](#architecture)
3. [Local setup](#local-setup)
4. [Environment variables](#environment-variables)
5. [Security and data minimisation](#security-and-data-minimisation)
6. [Testing](#testing)
7. [Project layout](#project-layout)
8. [What I'd change for production](PRODUCTION.md)

---

## Features

**Public page (`/`)**: the LendLoop name and tagline, a read-only list of
tools that are available right now (name and category only, nothing about
the owner), and a "Sign in to lend or borrow" button that opens Clerk.

**Signed in**

| View | What you can do |
| --- | --- |
| All tools (`/tools`) | Browse every listing with its availability (Available / On loan), filter by category, request a tool for a date range |
| My listings (`/listings`) | List a tool (name, category, condition, short description), edit it, remove it |
| My requests (`/requests`) | See what you asked to borrow, cancel a pending request |
| Incoming (`/incoming`) | Approve or decline requests for your tools, mark a loan returned |
| Admin (`/admin`, admins only) | Remove any listing, see every loan, mark a lender as Trusted Lender |

Every loan card shows its recent automation activity, for example
"Notification sent 5 minutes ago" or "Reminder sent 2 days ago". If n8n
could not be reached after all retries, the card says so.

**Roles**

- **user**: create, edit and remove their own listings only; request other
  people's tools; act only on requests for their own tools (approve, decline,
  mark returned) or on their own requests (cancel).
- **admin**: remove any listing, view all loans, set or clear Trusted Lender.
  Admins cannot edit other people's listings or act on loans they are not
  part of: moderation means removal, not impersonation.

These rules are enforced inside the Convex functions
([`convex/lib/rbac.ts`](convex/lib/rbac.ts)). The UI only hides buttons.

---

## Architecture

```
 Browser (Next.js + Clerk)     Convex                                      n8n (Docker)
 ─────────────────────────     ──────                                      ────────────
 Clerk session ──JWT──► queries / mutations
                        ├─ requireViewer()   who is calling
                        ├─ rbac.ts           may they do this?
                        └─ write loan + outbox row (same transaction)
                                   │ scheduler
                                   ▼
                        notifications.deliver (action)
                          HMAC-sign body ──── POST /webhook/lendloop-loan-events ──► Verify signature
                          retry 5x, backoff                                          ├─ invalid → 401
                          mark delivered/failed                                      ├─ valid   → 202
                                                                                     ├─ send notification (mock)
                        HTTP actions (http.ts) ◄── signed POST /automation/events ───┘  sign write-back
                          verify HMAC → 401
                          recordEvent (idempotency key)
                            created / duplicate / upgraded / conflict
                                                                                     Daily 09:00 UTC
                        POST /automation/overdue-loans ◄── signed ───────────────────  fetch overdue loans
                          returns reminder fields only                               send reminder (mock) per loan
                        POST /automation/events        ◄── signed, one per loan ─────  write result back

                                                         any failure after retries ──► Error workflow (logs it)
```

### Data model ([`convex/schema.ts`](convex/schema.ts))

| Table | Purpose |
| --- | --- |
| `users` | One row per Clerk identity. Holds `role` (`user`/`admin`) and `trustedLender`. Role is never taken from the client. |
| `tools` | Listings. Soft-deleted with `removedAt` so loan history keeps its reference. |
| `loans` | A borrow request and, once approved, the loan. `ownerId` is copied from the tool so every permission check is one read. Status machine: `pending → approved / declined / cancelled`, `approved → returned`. |
| `webhookDeliveries` | Outbox for Convex → n8n calls: status, attempts, last error. |
| `automationEvents` | Results n8n writes back, unique per `idempotencyKey`. Drives the activity line on each loan. |

Dates are calendar dates (`YYYY-MM-DD`, UTC) so ranges compare as strings
and don't drift across time zones. A tool is "On loan" when an approved,
unreturned loan has started; a loan is overdue when it is approved and its
end date has passed.

### Why an outbox

The loan change and the outbox row are written in the same Convex
transaction, and the delivery action is scheduled from it. An event is
never sent for a change that rolled back, and never lost while the webhook
is down: the action retries with exponential backoff (5 s, 10 s, 20 s, 40 s)
and after five attempts marks the delivery `failed`, which the loan card and
the admin view show.

### The n8n workflows ([`n8n/workflows/`](n8n/workflows))

1. **Loan request notifications** (`loan-request-notifications.json`):
   Webhook (raw body) → Verify signature → invalid: respond 401 / valid:
   respond 202 → Send notification (mock) → Sign write-back → Record result
   in Convex. If sending fails, the node's error output still records a
   `failed` outcome, so the failure shows on the loan.
2. **Daily overdue reminders** (`daily-overdue-reminders.json`): Schedule
   (09:00 UTC, plus a manual "Run now" trigger) → Sign query → Fetch overdue loans → one item per loan → Send
   reminders (mock; one bad address fails only that reminder) → Sign
   write-back → Record reminders in Convex.
3. **Error handler** (`error-handler.json`): the `errorWorkflow` of both
   workflows above. Logs the workflow, failing node, message and a link to
   the failed execution. Swap the log node for Slack/email in production.

All HTTP Request nodes retry three times, two seconds apart, before the
error workflow fires.

The workflow JSON is generated from readable sources in
[`n8n/src/`](n8n/src) by `npm run n8n:build`. Code nodes are assembled from
one shared HMAC helper ([`n8n/src/hmac.js`](n8n/src/hmac.js)) plus one script
each, so the signing logic exists once and is unit tested against the
Convex implementation. `npm run n8n:check` fails if the committed JSON is
stale or looks like it contains a secret.

"Mock" notifications log a line such as
`[mock-email] to=o***@example.com subject="New request to borrow your Cordless drill"`
to `docker compose logs n8n` and return the message in the execution data.
Replacing the Code node with an Email or Slack node keeps the same inputs
and outputs.

---

## Local setup

Requirements: Node 20+, Docker (for n8n).

### 1. Install

```bash
npm install
```

### 2. Convex (no account needed)

```bash
npx convex dev
```

Choose **Start without an account**. This runs a Convex backend on your
machine (API on `127.0.0.1:3210`, HTTP actions on `127.0.0.1:3211`), pushes
the functions, generates `convex/_generated/` and writes `CONVEX_DEPLOYMENT`
and `NEXT_PUBLIC_CONVEX_URL` into `.env.local`. Leave it running. In a
non-interactive shell, `CONVEX_AGENT_MODE=anonymous npx convex dev` does the
same.

Seed demo data (three neighbours, four tools, one overdue loan, one pending
request):

```bash
npx convex run seed:demo
```

### 3. Clerk

Start the app with no Clerk keys and Clerk's **keyless mode** creates a
temporary development instance; the sign-in modal works straight away.

For Convex to accept the Clerk session, the Clerk application needs the
Convex integration, which needs a free Clerk account:

1. Claim the keyless app (link in the Clerk banner in the running app) or
   create an application at <https://dashboard.clerk.com>.
2. In the Clerk dashboard, activate **Integrations → Convex** and copy the
   **Frontend API URL** it shows (e.g. `https://verb-noun-00.clerk.accounts.dev`).
3. `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://verb-noun-00.clerk.accounts.dev`
4. If you created a new app instead of claiming, put its keys in `.env.local`
   as `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`.

Until step 3 is done, the public page works and the signed-in area says that
Convex did not accept the session.

### 4. Run the app

```bash
npm run dev     # http://localhost:3000
```

Make yourself an admin after signing in once:

```bash
npx convex run users:promoteToAdmin '{"email":"you@example.com"}'
```

This is an internal function: whoever has deploy access can run it; a
browser cannot.

### 5. n8n

```bash
# Two random secrets, one per direction.
OUT=$(openssl rand -hex 32); IN=$(openssl rand -hex 32)

# Convex side
npx convex env set HMAC_SECRET_CONVEX_TO_N8N "$OUT"
npx convex env set HMAC_SECRET_N8N_TO_CONVEX "$IN"
npx convex env set N8N_LOAN_EVENTS_WEBHOOK_URL http://localhost:5678/webhook/lendloop-loan-events

# n8n side
cp n8n/.env.example n8n/.env
# edit n8n/.env: paste $OUT and $IN into the matching HMAC_SECRET_* lines and
# set N8N_ENCRYPTION_KEY to another `openssl rand -hex 32`.

docker compose up -d
./n8n/import.sh          # imports the three workflows and activates them
docker compose logs -f n8n
```

n8n listens on `127.0.0.1:5678` only. Open it in a browser to inspect
executions (n8n asks you to create a local owner login the first time).

Try the automations without signing in:

```bash
# Request notification: a seeded neighbour requests a tool (same code path as the UI).
npx convex run seed:demoRequest
docker compose logs n8n | grep mock-email

# Overdue reminders on demand (run it twice: the second run sends nothing,
# because the first run's write-back is stored under today's idempotency key).
docker compose exec -T -e N8N_RUNNERS_BROKER_PORT=5690 -e N8N_PORT=5691 \
  n8n n8n execute --id=llOverdueDaily01

# Results as Convex sees them
npx convex data automationEvents
npx convex data webhookDeliveries
```

The port overrides stop the one-off CLI run clashing with the running
instance. In the n8n UI the same thing is **Execute workflow**.

---

## Environment variables

| Where | Name | Purpose |
| --- | --- | --- |
| `.env.local` (Next.js) | `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | Written by `npx convex dev` |
| `.env.local` (Next.js) | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Leave empty for keyless dev mode |
| Convex (`npx convex env set`) | `CLERK_JWT_ISSUER_DOMAIN` | Clerk Frontend API URL; Convex validates JWTs against it |
| Convex | `N8N_LOAN_EVENTS_WEBHOOK_URL` | n8n production webhook URL |
| Convex | `HMAC_SECRET_CONVEX_TO_N8N` | Convex signs outgoing webhooks with this |
| Convex | `HMAC_SECRET_N8N_TO_CONVEX` | Convex verifies n8n's requests with this |
| `n8n/.env` (Docker) | `HMAC_SECRET_CONVEX_TO_N8N`, `HMAC_SECRET_N8N_TO_CONVEX` | Same two values, read by Code nodes via `$env` |
| `n8n/.env` | `CONVEX_SITE_URL` | Where n8n reaches Convex HTTP actions (`http://host.docker.internal:3211` locally, `https://<deployment>.convex.site` in the cloud) |
| `n8n/.env` | `N8N_ENCRYPTION_KEY` | Encrypts n8n's stored credentials |

Templates: [`.env.example`](.env.example) and
[`n8n/.env.example`](n8n/.env.example). Real `.env*` files are git-ignored.
All Convex code reads environment variables in one file,
[`convex/lib/env.ts`](convex/lib/env.ts).

---

## Security and data minimisation

### Authentication and authorisation

- Clerk issues the session; Convex validates the JWT against
  `CLERK_JWT_ISSUER_DOMAIN` ([`convex/auth.config.ts`](convex/auth.config.ts)).
  With no issuer configured, no identity is accepted and protected functions
  fail closed.
- Every public Convex function starts with `requireViewer()`
  ([`convex/lib/auth.ts`](convex/lib/auth.ts)) and then asks a pure rule in
  [`convex/lib/rbac.ts`](convex/lib/rbac.ts) (`canEditTool`, `canActOnLoan`,
  ...). The rules are unit tested on their own and again through the real
  functions.
- Role is stored server-side. `users.store` creates every user as `user`;
  the only way to become admin is the internal `users:promoteToAdmin`.
- The loan status machine is enforced server-side, so a returned loan can't
  be re-approved and overlapping approvals are refused.
- The signed-in layout calls Clerk's `auth.protect()`, following Clerk's
  current guidance to protect resources instead of middleware route
  matchers. It is a convenience; the data layer is the real gate.

### HMAC-signed traffic in both directions

- Two secrets, one per direction, so leaking one does not let an attacker
  forge traffic the other way.
- Signature: `v1=hex(HMAC-SHA256(secret, timestamp + "." + rawBody))` in
  `X-LendLoop-Signature`, with `X-LendLoop-Timestamp`.
- The receiver verifies the raw bytes (n8n's webhook uses the Raw Body
  option), compares in constant time, and rejects anything more than five
  minutes old, so a captured request can't be replayed later. The timestamp
  is inside the signed string, so it can't be refreshed.
- A missing secret means reject, never "skip verification".
- Convex answers a bare 401 and logs the reason server-side only. Bodies
  over 16 KB are refused before parsing.

### Secrets

- None in code and none in the workflow JSON. Convex reads them from its
  deployment environment; n8n Code nodes read them from the container
  environment through `$env`. `npm run n8n:check` and a unit test scan the
  exported JSON for secret-looking values.
- Trade-off: `$env` needs `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, which lets
  anyone who can edit workflows read the container environment. Acceptable
  for a single-owner instance; [PRODUCTION.md](PRODUCTION.md) has the
  alternative.
- `NODE_FUNCTION_ALLOW_BUILTIN=crypto` allows only `crypto` in Code nodes,
  and n8n's port is bound to `127.0.0.1`.

### Idempotent write-backs

- Keys are deterministic, not random: `overdue_reminder:<loanId>:<YYYY-MM-DD>`
  (one reminder per loan per day) and `request_notification:<deliveryId>:v1`
  (one per status change). A retried HTTP call, a re-run execution and a
  replayed workflow all produce the same key.
- `automation.recordEvent` looks the key up on an index inside the same
  transaction it writes in (Convex transactions are serialisable), so
  check-then-insert can't race:
  - nothing stored → `201 created`
  - identical event stored → `200 duplicate` (returns the stored id)
  - stored `failed`, now `sent` → `200 upgraded` (a later re-run succeeded)
  - anything else → `409 conflict` (a success is never downgraded; a key is
    never reused for another loan)
- The key must reference the loan in the body, so a valid signature for one
  loan can't write activity onto another.
- The overdue endpoint skips loans that already have a `sent` reminder
  today, so a second run on the same day sends nothing.
- Outbound, Convex sends the key in the body and as an `Idempotency-Key`
  header so a receiver can dedupe retries of the same webhook.

### Data minimisation

- Public page: tool name and category only. No owner, description or ids.
- Signed-in browse: the owner's first name and Trusted Lender badge only.
  Emails are never returned to other users.
- Notification webhook: only the person being notified (first name, email),
  the tool name, dates and status. The other party's details are not sent.
- Overdue endpoint: loan id, tool name, end date, days overdue, borrower
  first name and email. Nothing about the owner.
- "Today" is decided by Convex, not the caller, so n8n can't widen the query.
- n8n logs mask addresses (`o***@example.com`) and execution data is pruned
  after 7 days (`EXECUTIONS_DATA_MAX_AGE=168`).

---

## Testing

```bash
npm test            # vitest: unit + Convex integration tests
npm run lint
npm run typecheck   # app + convex/
npm run build
npm run n8n:check   # workflow JSON up to date and secret-free
npm run check       # lint + typecheck + tests + n8n:check
```

| File | Covers |
| --- | --- |
| `tests/hmac.test.ts` | Known HMAC vector; tampered body, wrong secret, stale and re-stamped requests rejected; fail-closed on missing secret; constant-time compare |
| `tests/rbac.test.ts` | Every role × action × status combination |
| `tests/idempotency.test.ts` | Deterministic keys, key validation, insert / duplicate / upgrade / conflict |
| `tests/domain.test.ts` | Date ranges, overlap, overdue, availability, status machine, recipient choice, backoff, "Reminder sent 2 days ago" |
| `tests/n8n-code.test.ts` | The exact n8n Code-node HMAC snippet interoperates with the Convex implementation both ways; workflow JSON has no secrets, has retries and an error workflow |
| `convex/lendloop.test.ts` | Real Convex functions on an in-memory backend (`convex-test`): RBAC enforced server-side, signed minimal webhook payload, retries then a visible failure, 401 on bad signatures, idempotent write-backs, upgrade/conflict, cross-loan key rejection |

---

## Project layout

```
convex/
  schema.ts                     tables and indexes
  auth.config.ts                Clerk JWT issuer
  users.ts tools.ts loans.ts    public queries and mutations
  notifications.ts              outbox delivery to n8n (signed, retried)
  automation.ts                 internal functions behind the n8n endpoints
  http.ts                       n8n-facing HTTP endpoints (HMAC verified)
  seed.ts                       demo data (internal)
  lib/                          pure, tested building blocks
    domain.ts  rbac.ts  hmac.ts  idempotency.ts  notify.ts
    auth.ts  env.ts  validators.ts  loanEvents.ts
src/
  app/page.tsx                  public page
  app/(app)/…                   tools, listings, requests, incoming, admin
  components/                   LoanCard, ToolForm, RequestForm, AppShell, ui
  lib/                          formatting, mutation hook
n8n/
  src/                          Code-node sources (shared HMAC helper + one per node)
  build.mjs                     generates workflows/*.json
  workflows/                    importable workflow JSON (no secrets)
  import.sh                     import + activate in the container
docker-compose.yml              n8n
PRODUCTION.md                   what I'd change for production
```
