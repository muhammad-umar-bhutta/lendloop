// @vitest-environment node
/**
 * The n8n Code nodes sign/verify with Node's crypto module while Convex uses
 * Web Crypto. These tests load the exact snippet that ships inside the
 * workflow JSON and prove both sides agree, in both directions.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeSignature,
  signRequest,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifySignature,
} from "../convex/lib/hmac";

type N8nHmac = {
  lendloopSign: (secret: string, body: string, nowMs?: number) => { timestamp: string; signature: string };
  lendloopVerify: (secret: string, body: string, ts: string, sig: string, nowMs?: number) => boolean;
  lendloopMaskEmail: (email: string | null) => string;
};

const snippet = readFileSync(join(__dirname, "../n8n/src/hmac.js"), "utf8");
const n8n = new Function(
  "require",
  `${snippet}\nreturn { lendloopSign, lendloopVerify, lendloopMaskEmail };`,
)(createRequire(import.meta.url)) as N8nHmac;

const SECRET = "shared-test-secret";
const BODY = JSON.stringify({ idempotencyKey: "overdue_reminder:abc:2026-12-09", outcome: "sent" });

describe("n8n <-> Convex signature compatibility", () => {
  it("n8n signs, Convex verifies", async () => {
    const { timestamp, signature } = n8n.lendloopSign(SECRET, BODY);
    expect(
      await verifySignature({ secret: SECRET, rawBody: BODY, timestamp, signature }),
    ).toEqual({ ok: true });
  });

  it("Convex signs, n8n verifies", async () => {
    const headers = await signRequest(SECRET, BODY);
    expect(
      n8n.lendloopVerify(SECRET, BODY, headers[TIMESTAMP_HEADER], headers[SIGNATURE_HEADER]),
    ).toBe(true);
  });

  it("both produce the same digest for the same input", async () => {
    const ts = "1765000000";
    const { signature } = n8n.lendloopSign(SECRET, BODY, Number(ts) * 1000);
    expect(signature).toBe(await computeSignature(SECRET, ts, BODY));
  });

  it("n8n rejects tampering, staleness and a missing secret", async () => {
    const { timestamp, signature } = n8n.lendloopSign(SECRET, BODY);
    expect(n8n.lendloopVerify(SECRET, `${BODY} `, timestamp, signature)).toBe(false);
    expect(n8n.lendloopVerify("other", BODY, timestamp, signature)).toBe(false);
    expect(n8n.lendloopVerify("", BODY, timestamp, signature)).toBe(false);
    const old = Date.now() - 10 * 60_000;
    const stale = n8n.lendloopSign(SECRET, BODY, old);
    expect(n8n.lendloopVerify(SECRET, BODY, stale.timestamp, stale.signature)).toBe(false);
    expect(() => n8n.lendloopSign("", BODY)).toThrow(/not configured/);
  });

  it("masks emails before they reach execution logs", () => {
    expect(n8n.lendloopMaskEmail("olivia@example.com")).toBe("o***@example.com");
    expect(n8n.lendloopMaskEmail(null)).toBe("(none)");
  });
});

describe("exported workflow JSON", () => {
  const files = ["loan-request-notifications.json", "daily-overdue-reminders.json", "error-handler.json"];
  const read = (f: string) => readFileSync(join(__dirname, "../n8n/workflows", f), "utf8");

  it.each(files)("%s contains no secret values", (file) => {
    const content = read(file);
    expect(content).not.toMatch(/sk_(test|live)_/);
    expect(content).not.toContain(SECRET);
    // Secrets are only ever referenced through the environment.
    expect(content).not.toMatch(/HMAC_SECRET_[A-Z_]+\s*[:=]\s*['"]/);
  });

  it("main workflows route failures to the error handler and retry HTTP calls", () => {
    for (const file of files.slice(0, 2)) {
      const wf = JSON.parse(read(file));
      expect(wf.settings.errorWorkflow).toBe("llErrorHandler01");
      const http = wf.nodes.filter((n: { type: string }) => n.type === "n8n-nodes-base.httpRequest");
      expect(http.length).toBeGreaterThan(0);
      for (const n of http) expect(n).toMatchObject({ retryOnFail: true, maxTries: 3 });
    }
  });
});
