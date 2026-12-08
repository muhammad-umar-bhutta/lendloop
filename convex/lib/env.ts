/**
 * The only place Convex code reads environment variables. Values are set
 * with `npx convex env set NAME value` and never committed.
 */
export const automationEnv = {
  /** n8n webhook that receives loan events (Convex -> n8n). */
  loanEventsWebhookUrl: () => process.env.N8N_LOAN_EVENTS_WEBHOOK_URL,
  /** Secret Convex uses to sign requests it sends to n8n. */
  outboundSecret: () => process.env.HMAC_SECRET_CONVEX_TO_N8N,
  /** Secret n8n uses to sign requests it sends to Convex. */
  inboundSecret: () => process.env.HMAC_SECRET_N8N_TO_CONVEX,
};
