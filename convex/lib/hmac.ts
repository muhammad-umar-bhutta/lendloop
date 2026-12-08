/**
 * HMAC-SHA256 signing shared by every machine-to-machine call between
 * Convex and n8n (both directions).
 *
 * Wire format (two headers on every request):
 *   X-LendLoop-Timestamp: <unix seconds>
 *   X-LendLoop-Signature: v1=<hex HMAC-SHA256 of `${timestamp}.${rawBody}`>
 *
 * Binding the timestamp into the signed string lets the receiver reject
 * replays outside a short tolerance window. Uses Web Crypto only, so the
 * same code runs in the Convex runtime, in Node (tests) and in the browser.
 */

export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const SIGNATURE_VERSION = "v1";
/** Requests older (or further in the future) than this are rejected. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Length-independent constant-time comparison of two strings. */
export function timingSafeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

export function signedMessage(timestamp: string, rawBody: string): string {
  return `${timestamp}.${rawBody}`;
}

export async function computeSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
): Promise<string> {
  if (!secret) throw new Error("HMAC secret is not configured");
  const digest = await hmacHex(secret, signedMessage(timestamp, rawBody));
  return `${SIGNATURE_VERSION}=${digest}`;
}

export type SignedHeaders = {
  [TIMESTAMP_HEADER]: string;
  [SIGNATURE_HEADER]: string;
};

/** Signs a raw body and returns the headers to send with it. */
export async function signRequest(
  secret: string,
  rawBody: string,
  nowMs: number = Date.now(),
): Promise<SignedHeaders> {
  const timestamp = Math.floor(nowMs / 1000).toString();
  return {
    [TIMESTAMP_HEADER]: timestamp,
    [SIGNATURE_HEADER]: await computeSignature(secret, timestamp, rawBody),
  };
}

export type VerifyResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "missing_secret"
        | "missing_headers"
        | "bad_timestamp"
        | "stale"
        | "bad_signature";
    };

export type VerifyInput = {
  secret: string | undefined;
  rawBody: string;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
  nowMs?: number;
  toleranceSeconds?: number;
};

/**
 * Verifies a signed request. Fails closed: a missing secret is a rejection,
 * never a pass-through.
 */
export async function verifySignature({
  secret,
  rawBody,
  timestamp,
  signature,
  nowMs = Date.now(),
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
}: VerifyInput): Promise<VerifyResult> {
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!timestamp || !signature) return { ok: false, reason: "missing_headers" };
  if (!/^\d{1,12}$/.test(timestamp)) return { ok: false, reason: "bad_timestamp" };

  const ageSeconds = Math.abs(nowMs / 1000 - Number(timestamp));
  if (ageSeconds > toleranceSeconds) return { ok: false, reason: "stale" };

  const expected = await computeSignature(secret, timestamp, rawBody);
  return timingSafeEqual(expected, signature)
    ? { ok: true }
    : { ok: false, reason: "bad_signature" };
}
