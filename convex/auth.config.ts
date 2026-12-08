import type { AuthConfig } from "convex/server";

/**
 * Convex validates Clerk-issued JWTs against this issuer. Set it with
 * `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev`.
 * Until it is set, no identity is accepted (every protected function fails
 * closed with UNAUTHENTICATED) but the public landing page still works.
 */
const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN;

export default {
  providers: issuer ? [{ domain: issuer, applicationID: "convex" }] : [],
} satisfies AuthConfig;
