// Sign the request for today's overdue loans. Convex decides what "today"
// is, so the body carries nothing the caller could use to widen the query.
const body = '{}';
const { timestamp, signature } = lendloopSign($env.HMAC_SECRET_N8N_TO_CONVEX, body);
return [{ json: { body, timestamp, signature } }];
