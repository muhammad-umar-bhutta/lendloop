# What I'd change for production

The take-home keeps things small on purpose. Before real neighbours used it,
I would change these, roughly in priority order.

1. **Real notifications, with consent.** Replace the mock Code nodes with an
   email provider (Postmark/SES) or push. Add per-user notification
   preferences and an unsubscribe link, and send the email from n8n through
   an n8n credential, not an env var.

2. **Secrets out of `$env`.** Turn `N8N_BLOCK_ENV_ACCESS_IN_NODE` back on and
   move the HMAC secrets to n8n external secrets (Vault / AWS Secrets
   Manager) or run signing in a tiny sidecar. Rotate secrets with a
   two-key overlap (accept `v1` signatures from the old and new secret for a
   window), which the `v1=` prefix already leaves room for.

3. **Run n8n properly.** Postgres instead of SQLite, queue mode with Redis
   and separate workers, external task runners, HTTPS behind a reverse
   proxy, an allowlist so only Convex can reach the webhook path, backups
   of the n8n database, and the encryption key in a secret manager.

4. **Alert on failure, not just log.** Point the error workflow at Slack or
   PagerDuty, and add a Convex cron that alerts when `webhookDeliveries`
   has rows stuck in `failed`, plus an admin "retry" button for them. Add a
   dead-man check that the daily reminder actually ran.

5. **Scale the reads.** Listing queries read loans per tool, which is fine
   for a neighbourhood but not for a city. Denormalise an `availability`
   field on `tools` (updated in the same mutation that changes a loan),
   paginate the lists with `usePaginatedQuery`, and page the overdue batch
   (it takes 200 at a time today).

6. **Clerk as the source of profile data.** Sync users with a Clerk webhook
   (`user.created/updated/deleted`, verified with Svix) instead of the
   client-called `users.store`, and handle account deletion by removing
   listings and anonymising loan history.

7. **Time zones.** Loans use UTC calendar dates. A neighbourhood has one
   time zone, so store it per community and compute "today" and overdue in
   that zone, and send reminders at 09:00 local time.

8. **Abuse and moderation.** Rate-limit requests per user (Convex
   rate-limiter component), cap open requests, add a report-listing flow and
   an audit log of admin actions (who removed what, who granted Trusted
   Lender).

9. **Typed Convex env.** Declare the env vars in `convex.config.ts` and use
   the generated typed `env` object (still beta when this was written), so a
   deploy fails fast when a variable is missing.

10. **Delivery and CI.** GitHub Actions running lint, typecheck, tests,
    `n8n:check` and build on every PR; Convex preview deployments per
    branch; Playwright end-to-end tests for the main flows with a Clerk test
    user; error tracking (Sentry) in the Next.js app.
