import { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const DEFAULT_MIGRATIONS_DIR = resolve(
  import.meta.dirname,
  "..",
  "..",
  "migrations",
);

export function openForgeDatabase(
  dbPath: string,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Database {
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  runMigrations(db, migrationsDir);
  return db;
}

export function runMigrations(
  db: Database,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS df_schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const appliedStmt = db.query<{ version: string }, [string]>(
    "SELECT version FROM df_schema_migrations WHERE version = ?",
  );
  const insertStmt = db.query(
    "INSERT INTO df_schema_migrations (version, applied_at) VALUES (?, ?)",
  );

  const newlyApplied: string[] = [];
  for (const file of files) {
    const existing = appliedStmt.get(file);
    if (existing) continue;
    const sql = readFileSync(join(migrationsDir, file), "utf-8");
    db.transaction(() => {
      db.exec(sql);
      insertStmt.run(file, new Date().toISOString());
    })();
    newlyApplied.push(file);
  }
  return newlyApplied;
}
