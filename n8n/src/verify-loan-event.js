// Verify the HMAC signature Convex put on the webhook call, then keep only
// the fields the notification needs. Unsigned or stale requests stop here.
const item = $input.first();
const headers = item.json.headers || {};

// The signature covers the exact bytes Convex sent, so read the raw body.
let rawBody;
const raw = item.binary && item.binary.data;
if (raw && raw.id) {
  rawBody = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8');
} else if (raw && raw.data) {
  rawBody = Buffer.from(raw.data, 'base64').toString('utf8');
} else {
  // Fallback when Raw Body is off: Convex sends compact JSON.stringify output,
  // which re-serialising the parsed body reproduces byte for byte.
  rawBody = JSON.stringify(item.json.body);
}

const valid = lendloopVerify(
  $env.HMAC_SECRET_CONVEX_TO_N8N,
  rawBody,
  headers['x-lendloop-timestamp'],
  headers['x-lendloop-signature'],
);
if (!valid) {
  return [{ json: { valid: false } }];
}

const event = JSON.parse(rawBody);
return [
  {
    json: {
      valid: true,
      idempotencyKey: event.idempotencyKey,
      event: event.event,
      loan: event.loan,
      recipient: event.recipient,
    },
  },
];
