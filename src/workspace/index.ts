import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import type { ScultaUnit } from "../../lib/index.d.ts";
import type { DeftlyForgeConfig } from "../config/index.ts";
import {
  ALLOWED_CAD_EXTENSIONS,
  assertInputSizeWithinLimit,
  recordAudit,
  resolveSafeWorkspacePath,
} from "../security/index.ts";

export interface ProjectRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  root_path: string;
  default_profile: string;
  unit: ScultaUnit;
  settings_json: string;
  created_at: string;
  updated_at: string;
}

export interface CadFileRecord {
  id: string;
  project_id: string;
  rel_path: string;
  format: string;
  sha256: string;
  size_bytes: number;
  metadata_json: string;
  registered_at: string;
}

export function slugifyProjectName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) {
    throw new Error("Project name must contain at least one alphanumeric char");
  }
  return slug;
}

export function createProject(
  db: Database,
  config: DeftlyForgeConfig,
  input: {
    name: string;
    slug?: string;
    description?: string;
    defaultProfile?: string;
    unit?: ScultaUnit;
    actor?: string;
  },
): ProjectRecord {
  const id = crypto.randomUUID();
  const slug = input.slug ? slugifyProjectName(input.slug) : slugifyProjectName(input.name);
  const now = new Date().toISOString();
  const defaultProfile = input.defaultProfile?.trim() || "strict-manifold";
  const unit: ScultaUnit = input.unit ?? "mm";

  db.query(
    `INSERT INTO df_projects (id, name, slug, description, root_path, default_profile, unit, settings_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)`,
  ).run(
    id,
    input.name.trim(),
    slug,
    input.description?.trim() ?? "",
    resolve(config.workspaceRoot),
    defaultProfile,
    unit,
    now,
    now,
  );

  recordAudit(db, {
    actor: input.actor ?? "cli",
    action: "project.create",
    resourceType: "project",
    resourceId: id,
    status: "ok",
    detail: { slug, unit, defaultProfile },
  });

  return getProject(db, id)!;
}

export function listProjects(db: Database): ProjectRecord[] {
  return db
    .query<ProjectRecord, []>(
      "SELECT * FROM df_projects ORDER BY updated_at DESC",
    )
    .all();
}

export function getProject(
  db: Database,
  idOrSlug: string,
): ProjectRecord | null {
  return (
    db
      .query<ProjectRecord, [string, string]>(
        "SELECT * FROM df_projects WHERE id = ? OR slug = ? LIMIT 1",
      )
      .get(idOrSlug, idOrSlug) ?? null
  );
}

export function updateProjectSettings(
  db: Database,
  input: {
    projectId: string;
    defaultProfile?: string;
    unit?: ScultaUnit;
    settings?: Record<string, unknown>;
    actor?: string;
  },
): ProjectRecord {
  const existing = getProject(db, input.projectId);
  if (!existing) {
    throw new Error(`Project not found: ${input.projectId}`);
  }
  const now = new Date().toISOString();
  const mergedSettings = input.settings
    ? { ...JSON.parse(existing.settings_json || "{}"), ...input.settings }
    : JSON.parse(existing.settings_json || "{}");

  db.query(
    `UPDATE df_projects
     SET default_profile = ?, unit = ?, settings_json = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    input.defaultProfile ?? existing.default_profile,
    input.unit ?? existing.unit,
    JSON.stringify(mergedSettings),
    now,
    existing.id,
  );

  recordAudit(db, {
    actor: input.actor ?? "cli",
    action: "project.update_settings",
    resourceType: "project",
    resourceId: existing.id,
    status: "ok",
  });

  return getProject(db, existing.id)!;
}

export function registerCadFile(
  db: Database,
  config: DeftlyForgeConfig,
  input: {
    projectId: string;
    filePath: string;
    metadata?: Record<string, unknown>;
    actor?: string;
  },
): CadFileRecord {
  const project = getProject(db, input.projectId);
  if (!project) {
    throw new Error(`Project not found: ${input.projectId}`);
  }

  let safeAbsPath: string;
  try {
    safeAbsPath = resolveSafeWorkspacePath(config.workspaceRoot, input.filePath, {
      mustExist: true,
      allowedExtensions: ALLOWED_CAD_EXTENSIONS,
    });
  } catch (err) {
    recordAudit(db, {
      actor: input.actor ?? "cli",
      action: "file.register",
      resourceType: "cad_file",
      resourceId: input.filePath,
      status: "denied",
      detail: { error: err instanceof Error ? err.message : String(err) },
    });
    throw err;
  }

  const bytes = readFileSync(safeAbsPath);
  assertInputSizeWithinLimit(bytes.byteLength, config.maxInputBytes, input.filePath);

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const relPath = relative(realpathSync(resolve(config.workspaceRoot)), safeAbsPath);
  const format = extname(safeAbsPath).slice(1).toLowerCase();
  const now = new Date().toISOString();

  const existing = db
    .query<CadFileRecord, [string, string]>(
      "SELECT * FROM df_cad_files WHERE project_id = ? AND rel_path = ? LIMIT 1",
    )
    .get(project.id, relPath);

  const id = existing?.id ?? crypto.randomUUID();
  if (existing) {
    db.query(
      `UPDATE df_cad_files
       SET format = ?, sha256 = ?, size_bytes = ?, metadata_json = ?, registered_at = ?
       WHERE id = ?`,
    ).run(
      format,
      sha256,
      bytes.byteLength,
      JSON.stringify(input.metadata ?? {}),
      now,
      id,
    );
  } else {
    db.query(
      `INSERT INTO df_cad_files (id, project_id, rel_path, format, sha256, size_bytes, metadata_json, registered_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      project.id,
      relPath,
      format,
      sha256,
      bytes.byteLength,
      JSON.stringify(input.metadata ?? {}),
      now,
    );
  }

  recordAudit(db, {
    actor: input.actor ?? "cli",
    action: "file.register",
    resourceType: "cad_file",
    resourceId: id,
    status: "ok",
    detail: { relPath, sha256, sizeBytes: bytes.byteLength },
  });

  return db
    .query<CadFileRecord, [string]>("SELECT * FROM df_cad_files WHERE id = ?")
    .get(id)!;
}

export function listProjectFiles(
  db: Database,
  projectId: string,
): CadFileRecord[] {
  return db
    .query<CadFileRecord, [string]>(
      "SELECT * FROM df_cad_files WHERE project_id = ? ORDER BY registered_at DESC",
    )
    .all(projectId);
}
