// Sign each write-back for Convex. The idempotency key travels in the body
// (covered by the signature) and as a header, so a retried request records
// the event once.
const secret = $env.HMAC_SECRET_N8N_TO_CONVEX;
return $input.all().map((item) => {
  const r = item.json;
  const body = JSON.stringify({
    idempotencyKey: r.idempotencyKey,
    loanId: r.loanId,
    kind: r.kind,
    outcome: r.outcome,
    channel: r.channel,
    detail: r.detail,
  });
  const { timestamp, signature } = lendloopSign(secret, body);
  return { json: { body, timestamp, signature, idempotencyKey: r.idempotencyKey } };
});
