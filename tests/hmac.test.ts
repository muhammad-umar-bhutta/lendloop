import { describe, expect, it } from "vitest";
import {
  computeSignature,
  signRequest,
  SIGNATURE_HEADER,
  timingSafeEqual,
  TIMESTAMP_HEADER,
  verifySignature,
} from "../convex/lib/hmac";

const SECRET = "test-secret-not-real";
const BODY = JSON.stringify({ loanId: "abc", status: "approved" });
const NOW = 1_765_000_000_000;

describe("computeSignature", () => {
  it("matches a known HMAC-SHA256 vector", async () => {
    // echo -n "1700000000.hello" | openssl dgst -sha256 -hmac "key"
    const sig = await computeSignature("key", "1700000000", "hello");
    expect(sig).toBe("v1=4d583a269f4f276a3fa80ff31b5a01879a848096983222a17893d198418939aa");
  });

  it("is deterministic and depends on secret, timestamp and body", async () => {
    const a = await computeSignature(SECRET, "1", BODY);
    expect(await computeSignature(SECRET, "1", BODY)).toBe(a);
    expect(await computeSignature("other", "1", BODY)).not.toBe(a);
    expect(await computeSignature(SECRET, "2", BODY)).not.toBe(a);
    expect(await computeSignature(SECRET, "1", `${BODY} `)).not.toBe(a);
  });

  it("refuses to sign without a secret", async () => {
    await expect(computeSignature("", "1", BODY)).rejects.toThrow(/not configured/);
  });
});

describe("verifySignature", () => {
  async function signed(nowMs = NOW) {
    const headers = await signRequest(SECRET, BODY, nowMs);
    return {
      timestamp: headers[TIMESTAMP_HEADER],
      signature: headers[SIGNATURE_HEADER],
    };
  }

  it("accepts a fresh, correctly signed request", async () => {
    const h = await signed();
    expect(await verifySignature({ secret: SECRET, rawBody: BODY, ...h, nowMs: NOW })).toEqual({
      ok: true,
    });
  });

  it("rejects a tampered body", async () => {
    const h = await signed();
    const result = await verifySignature({
      secret: SECRET,
      rawBody: BODY.replace("approved", "returned"),
      ...h,
      nowMs: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects the wrong secret", async () => {
    const h = await signed();
    const result = await verifySignature({ secret: "wrong", rawBody: BODY, ...h, nowMs: NOW });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects replays outside the tolerance window", async () => {
    const h = await signed(NOW - 10 * 60_000);
    const result = await verifySignature({ secret: SECRET, rawBody: BODY, ...h, nowMs: NOW });
    expect(result).toEqual({ ok: false, reason: "stale" });
  });

  it("rejects a re-stamped request (timestamp is part of the signature)", async () => {
    const h = await signed(NOW - 10 * 60_000);
    const freshTs = Math.floor(NOW / 1000).toString();
    const result = await verifySignature({
      secret: SECRET,
      rawBody: BODY,
      timestamp: freshTs,
      signature: h.signature,
      nowMs: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("fails closed when the secret is not configured", async () => {
    const h = await signed();
    const result = await verifySignature({ secret: undefined, rawBody: BODY, ...h, nowMs: NOW });
    expect(result).toEqual({ ok: false, reason: "missing_secret" });
  });

  it("rejects missing or malformed headers", async () => {
    expect(
      await verifySignature({ secret: SECRET, rawBody: BODY, timestamp: null, signature: "x" }),
    ).toEqual({ ok: false, reason: "missing_headers" });
    expect(
      await verifySignature({ secret: SECRET, rawBody: BODY, timestamp: "12abc", signature: "x" }),
    ).toEqual({ ok: false, reason: "bad_timestamp" });
  });
});

describe("timingSafeEqual", () => {
  it("compares by value, including different lengths", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });
});
