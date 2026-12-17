import type { Database } from "bun:sqlite";
import { timingSafeEqual } from "node:crypto";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";

export const ALLOWED_CAD_EXTENSIONS = new Set([
  ".sculta",
  ".glb",
  ".obj",
  ".stl",
]);

export const ALLOWED_EXPORT_EXTENSIONS = new Set([
  ".glb",
  ".step",
  ".3mf",
  ".stl",
  ".obj",
  ".png",
  ".svg",
  ".json",
  ".md",
]);

export class SecurityError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SecurityError";
    this.code = code;
  }
}

function isSubpath(rootReal: string, candidateReal: string): boolean {
  const rel = relative(rootReal, candidateReal);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function checkNoDanglingOrEscapingSymlinks(
  rootReal: string,
  resolvedCandidate: string,
): void {
  const rel = relative(rootReal, resolvedCandidate);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new SecurityError(
      "PATH_ESCAPE",
      `Path escapes configured workspace root: ${resolvedCandidate}`,
    );
  }
  const parts = rel.split(sep).filter(Boolean);
  let cursor = rootReal;
  for (const part of parts) {
    cursor = resolve(cursor, part);
    try {
      const lst = lstatSync(cursor);
      if (lst.isSymbolicLink()) {
        if (!existsSync(cursor)) {
          throw new SecurityError(
            "DANGLING_SYMLINK",
            `Dangling symlink rejected inside workspace: ${part}`,
          );
        }
        const realTarget = realpathSync(cursor);
        if (!isSubpath(rootReal, realTarget)) {
          throw new SecurityError(
            "SYMLINK_ESCAPE",
            `Symlink target escapes workspace root: ${part}`,
          );
        }
      }
    } catch (err) {
      if (err instanceof SecurityError) throw err;
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code === "ENOENT") {
        // Non-existent intermediate/leaf path; safe as long as parent wasn't an escaping symlink
        break;
      }
      throw new SecurityError(
        "FS_CHECK_FAILED",
        `Filesystem validation failed: ${nodeErr.message}`,
      );
    }
  }
}

export function resolveSafeWorkspacePath(
  workspaceRoot: string,
  userPath: string,
  options: {
    mustExist?: boolean;
    allowedExtensions?: Set<string>;
  } = {},
): string {
  if (!userPath || typeof userPath !== "string") {
    throw new SecurityError("INVALID_PATH", "Path must be a non-empty string");
  }
  if (userPath.includes("\0")) {
    throw new SecurityError("INVALID_PATH", "NUL byte in path is forbidden");
  }

  const rootReal = realpathSync(resolve(workspaceRoot));
  const candidate = isAbsolute(userPath)
    ? resolve(userPath)
    : resolve(rootReal, userPath);

  if (!isSubpath(rootReal, candidate)) {
    throw new SecurityError(
      "PATH_ESCAPE",
      `Path "${userPath}" escapes workspace root`,
    );
  }

  checkNoDanglingOrEscapingSymlinks(rootReal, candidate);

  if (options.mustExist) {
    if (!existsSync(candidate)) {
      throw new SecurityError("NOT_FOUND", `File not found: ${userPath}`);
    }
    const realLeaf = realpathSync(candidate);
    if (!isSubpath(rootReal, realLeaf)) {
      throw new SecurityError(
        "SYMLINK_ESCAPE",
        `Resolved path escapes workspace root: ${userPath}`,
      );
    }
  } else {
    const parent = dirname(candidate);
    if (existsSync(parent)) {
      const realParent = realpathSync(parent);
      if (!isSubpath(rootReal, realParent)) {
        throw new SecurityError(
          "SYMLINK_ESCAPE",
          `Parent directory escapes workspace root: ${userPath}`,
        );
      }
    }
  }

  if (options.allowedExtensions) {
    const ext = extname(candidate).toLowerCase();
    if (!options.allowedExtensions.has(ext)) {
      throw new SecurityError(
        "DISALLOWED_EXTENSION",
        `File extension "${ext || "(none)"}" is not in allowlist`,
      );
    }
  }

  return candidate;
}

export function assertInputSizeWithinLimit(
  byteLength: number,
  maxBytes: number,
  label = "input",
): void {
  if (byteLength > maxBytes) {
    throw new SecurityError(
      "INPUT_TOO_LARGE",
      `${label} size (${byteLength} bytes) exceeds limit (${maxBytes} bytes)`,
    );
  }
}

export function sanitizeArtifactName(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!base || base === "." || base === "..") {
    throw new SecurityError("INVALID_ARTIFACT_NAME", "Invalid artifact name");
  }
  return base;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new SecurityError(
              "JOB_TIMEOUT",
              `${label} exceeded timeout of ${timeoutMs}ms`,
            ),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function verifyBearerAuth(
  authHeader: string | null,
  expectedToken: string | null,
): boolean {
  if (!expectedToken) return true;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const provided = Buffer.from(authHeader.slice("Bearer ".length).trim());
  const expected = Buffer.from(expectedToken);
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

export function recordAudit(
  db: Database,
  entry: {
    actor: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    status: "ok" | "denied" | "error";
    detail?: Record<string, unknown>;
  },
): void {
  db.query(
    `INSERT INTO df_audit_logs (id, actor, action, resource_type, resource_id, status, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    entry.actor,
    entry.action,
    entry.resourceType,
    entry.resourceId ?? null,
    entry.status,
    JSON.stringify(entry.detail ?? {}),
    new Date().toISOString(),
  );
}
