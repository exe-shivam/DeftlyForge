import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ALLOWED_CAD_EXTENSIONS,
  assertInputSizeWithinLimit,
  resolveSafeWorkspacePath,
  sanitizeArtifactName,
  SecurityError,
  verifyBearerAuth,
  withTimeout,
} from "../../src/security/index.ts";

let rootDir = "";
let outsideDir = "";

describe("security boundaries & workspace confinement", () => {
  beforeAll(() => {
    rootDir = mkdtempSync(join(tmpdir(), "df-sec-root-"));
    outsideDir = mkdtempSync(join(tmpdir(), "df-sec-out-"));
    writeFileSync(join(rootDir, "part.sculta"), "box(10,10,10)");
    writeFileSync(join(outsideDir, "secret.sculta"), "box(1,1,1)");
    symlinkSync(
      join(outsideDir, "secret.sculta"),
      join(rootDir, "escape.sculta"),
    );
    symlinkSync(
      join(outsideDir, "does-not-exist.sculta"),
      join(rootDir, "dangling.sculta"),
    );
  });

  afterAll(() => {
    rmSync(rootDir, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  });

  test("allows valid CAD file inside workspace root", () => {
    const safe = resolveSafeWorkspacePath(rootDir, "part.sculta", {
      mustExist: true,
      allowedExtensions: ALLOWED_CAD_EXTENSIONS,
    });
    expect(safe.endsWith("part.sculta")).toBe(true);
  });

  test("blocks path traversal, NUL bytes, symlink escapes, dangling symlinks, and disallowed extensions", () => {
    expect(() =>
      resolveSafeWorkspacePath(rootDir, "../etc/passwd", {
        allowedExtensions: ALLOWED_CAD_EXTENSIONS,
      }),
    ).toThrow(SecurityError);

    expect(() =>
      resolveSafeWorkspacePath(rootDir, "part\0.sculta"),
    ).toThrow("NUL byte");

    expect(() =>
      resolveSafeWorkspacePath(rootDir, "escape.sculta", {
        mustExist: true,
        allowedExtensions: ALLOWED_CAD_EXTENSIONS,
      }),
    ).toThrow("escapes workspace root");

    expect(() =>
      resolveSafeWorkspacePath(rootDir, "dangling.sculta", {
        mustExist: true,
      }),
    ).toThrow("Dangling symlink");

    expect(() =>
      resolveSafeWorkspacePath(rootDir, "part.exe", {
        allowedExtensions: ALLOWED_CAD_EXTENSIONS,
      }),
    ).toThrow("not in allowlist");
  });

  test("enforces input size caps, artifact sanitization, timeouts, and timing-safe auth", async () => {
    expect(() => assertInputSizeWithinLimit(2048, 1024, "cad")).toThrow(
      "exceeds limit",
    );
    expect(sanitizeArtifactName("../../evil name?.glb")).toBe(
      ".._.._evil_name_.glb",
    );

    await expect(
      withTimeout(new Promise(() => {}), 30, "slow-job"),
    ).rejects.toThrow("exceeded timeout");

    expect(verifyBearerAuth("Bearer topsecret", "topsecret")).toBe(true);
    expect(verifyBearerAuth("Bearer wrong", "topsecret")).toBe(false);
    expect(verifyBearerAuth(null, "topsecret")).toBe(false);
  });
});
