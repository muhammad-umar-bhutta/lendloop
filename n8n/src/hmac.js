// --- LendLoop HMAC helpers -------------------------------------------------
// Shared by every Code node that signs or verifies. n8n/build.mjs inlines this
// file into those nodes so the logic exists once in the repo. Wire format is
// identical to convex/lib/hmac.ts:
//   X-LendLoop-Timestamp: unix seconds
//   X-LendLoop-Signature: v1=hex(HMAC-SHA256(secret, `${timestamp}.${rawBody}`))
const crypto = require('crypto');
const LENDLOOP_TOLERANCE_SECONDS = 300;

function lendloopDigest(secret, timestamp, rawBody) {
  return 'v1=' + crypto.createHmac('sha256', secret).update(timestamp + '.' + rawBody).digest('hex');
}

function lendloopSign(secret, rawBody, nowMs) {
  if (!secret) throw new Error('HMAC secret is not configured in the n8n environment');
  const timestamp = String(Math.floor((nowMs || Date.now()) / 1000));
  return { timestamp, signature: lendloopDigest(secret, timestamp, rawBody) };
}

function lendloopVerify(secret, rawBody, timestamp, signature, nowMs) {
  if (!secret || !timestamp || !signature) return false;
  if (!/^\d{1,12}$/.test(String(timestamp))) return false;
  const age = Math.abs((nowMs || Date.now()) / 1000 - Number(timestamp));
  if (age > LENDLOOP_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(lendloopDigest(secret, String(timestamp), rawBody));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/** Logs addresses as "o***@example.com" so execution logs hold no full emails. */
function lendloopMaskEmail(email) {
  if (!email) return '(none)';
  const [user, domain] = String(email).split('@');
  return user.slice(0, 1) + '***@' + domain;
}
// ---------------------------------------------------------------------------
