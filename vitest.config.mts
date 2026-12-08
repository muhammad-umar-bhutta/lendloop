import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // edge-runtime matches the Convex runtime; the pure-logic tests do not
    // care, so one environment covers both.
    environment: "edge-runtime",
    include: ["tests/**/*.test.ts", "convex/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
