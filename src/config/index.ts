import { resolve } from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface DeftlyForgeConfig {
  workspaceRoot: string;
  dbPath: string;
  maxInputBytes: number;
  jobTimeoutMs: number;
  bindHost: string;
  bindPort: number;
  authToken: string | null;
  logLevel: LogLevel;
}

const VALID_LOG_LEVELS = new Set<LogLevel>(["debug", "info", "warn", "error"]);

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid ${name}: expected integer between ${min} and ${max}, got "${raw}"`,
    );
  }
  return parsed;
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): DeftlyForgeConfig {
  const workspaceRoot = resolve(
    env.DEFTLYFORGE_WORKSPACE_DIR?.trim() || process.cwd(),
  );
  const dbPath = resolve(
    workspaceRoot,
    env.DEFTLYFORGE_DB_PATH?.trim() || ".deftlyforge/deftlyforge.db",
  );
  const maxInputBytes = parsePositiveInt(
    env.DEFTLYFORGE_MAX_INPUT_BYTES,
    10 * 1024 * 1024,
    1024,
    100 * 1024 * 1024,
    "DEFTLYFORGE_MAX_INPUT_BYTES",
  );
  const jobTimeoutMs = parsePositiveInt(
    env.DEFTLYFORGE_JOB_TIMEOUT_MS,
    30_000,
    500,
    300_000,
    "DEFTLYFORGE_JOB_TIMEOUT_MS",
  );
  const bindHost = env.DEFTLYFORGE_BIND_HOST?.trim() || "127.0.0.1";
  const bindPort = parsePositiveInt(
    env.DEFTLYFORGE_PORT,
    4310,
    1,
    65535,
    "DEFTLYFORGE_PORT",
  );
  const authToken = env.DEFTLYFORGE_AUTH_TOKEN?.trim() || null;
  const rawLevel = (env.DEFTLYFORGE_LOG_LEVEL?.trim() || "info") as LogLevel;
  if (!VALID_LOG_LEVELS.has(rawLevel)) {
    throw new Error(
      `Invalid DEFTLYFORGE_LOG_LEVEL "${rawLevel}". Expected debug|info|warn|error`,
    );
  }

  return {
    workspaceRoot,
    dbPath,
    maxInputBytes,
    jobTimeoutMs,
    bindHost,
    bindPort,
    authToken,
    logLevel: rawLevel,
  };
}
