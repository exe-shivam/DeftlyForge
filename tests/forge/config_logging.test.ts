import { describe, expect, test } from "bun:test";
import { loadConfig } from "../../src/config/index.ts";
import { redactValue, StructuredLogger } from "../../src/logging/index.ts";

describe("config & structured logging", () => {
  test("loads defaults and rejects out-of-range numeric env vars", () => {
    const cfg = loadConfig({});
    expect(cfg.bindHost).toBe("127.0.0.1");
    expect(cfg.bindPort).toBe(4310);
    expect(cfg.maxInputBytes).toBe(10 * 1024 * 1024);

    expect(() =>
      loadConfig({ DEFTLYFORGE_PORT: "99999" }),
    ).toThrow("Invalid DEFTLYFORGE_PORT");
    expect(() =>
      loadConfig({ DEFTLYFORGE_LOG_LEVEL: "verbose" }),
    ).toThrow("Invalid DEFTLYFORGE_LOG_LEVEL");
  });

  test("redacts sensitive keys in structured log output", () => {
    const lines: string[] = [];
    const logger = new StructuredLogger("test", "info", (l) => lines.push(l));
    logger.info("auth check", {
      authToken: "super-secret",
      nested: { apiKey: "key-123", safe: "ok" },
    });

    expect(lines.length).toBe(1);
    const parsed = JSON.parse(lines[0]!) as {
      meta: { authToken: string; nested: { apiKey: string; safe: string } };
    };
    expect(parsed.meta.authToken).toBe("[REDACTED]");
    expect(parsed.meta.nested.apiKey).toBe("[REDACTED]");
    expect(parsed.meta.nested.safe).toBe("ok");

    const redacted = redactValue({ bearer: "abc" }) as { bearer: string };
    expect(redacted.bearer).toBe("[REDACTED]");
  });
});
