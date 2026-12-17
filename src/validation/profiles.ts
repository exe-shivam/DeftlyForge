import type { Database } from "bun:sqlite";
import type { ScultaExportFormat } from "../../lib/index.d.ts";

export interface QualityProfileConfig {
  requireWatertight: boolean;
  requireConsistentWinding: boolean;
  maxNonManifoldEdges: number;
  maxBoundaryEdges: number;
  maxDegenerateFaces: number;
  maxNanVerts: number;
  minWallThicknessMm: number | null;
  maxFaceCount: number | null;
  maxLintWarnings: number;
  failOnIntersectingContacts: boolean;
  exportFormats: ScultaExportFormat[];
}

export interface QualityProfile {
  id: string;
  name: string;
  version: string;
  description: string;
  config: QualityProfileConfig;
  isBuiltin: boolean;
  createdAt: string;
}

export const BUILTIN_PROFILES: Array<
  Omit<QualityProfile, "id" | "createdAt">
> = [
  {
    name: "strict-manifold",
    version: "1.0.0",
    description:
      "Default strict watertight manifold check with zero non-manifold/boundary edges and clean Sculta craftsmanship lint.",
    isBuiltin: true,
    config: {
      requireWatertight: true,
      requireConsistentWinding: true,
      maxNonManifoldEdges: 0,
      maxBoundaryEdges: 0,
      maxDegenerateFaces: 0,
      maxNanVerts: 0,
      minWallThicknessMm: null,
      maxFaceCount: null,
      maxLintWarnings: 0,
      failOnIntersectingContacts: true,
      exportFormats: ["png", "svg", "glb", "step"],
    },
  },
  {
    name: "fdm-readiness-draft",
    version: "1.0.0",
    description:
      "Configurable additive-manufacturing geometry check enforcing watertightness and an explicit >= 1.2 mm minimum wall thickness threshold (configurable per workspace).",
    isBuiltin: true,
    config: {
      requireWatertight: true,
      requireConsistentWinding: true,
      maxNonManifoldEdges: 0,
      maxBoundaryEdges: 0,
      maxDegenerateFaces: 0,
      maxNanVerts: 0,
      minWallThicknessMm: 1.2,
      maxFaceCount: 500_000,
      maxLintWarnings: 2,
      failOnIntersectingContacts: true,
      exportFormats: ["png", "svg", "3mf", "stl"],
    },
  },
  {
    name: "cnc-inspection-envelope",
    version: "1.0.0",
    description:
      "Solid-body geometry check exporting analytic B-Rep STEP AP214 + orthographic SVG blueprints with zero intersecting contacts.",
    isBuiltin: true,
    config: {
      requireWatertight: true,
      requireConsistentWinding: true,
      maxNonManifoldEdges: 0,
      maxBoundaryEdges: 0,
      maxDegenerateFaces: 0,
      maxNanVerts: 0,
      minWallThicknessMm: 1.5,
      maxFaceCount: null,
      maxLintWarnings: 0,
      failOnIntersectingContacts: true,
      exportFormats: ["png", "svg", "step", "glb"],
    },
  },
  {
    name: "lightweight-mesh",
    version: "1.0.0",
    description:
      "Permissive preview & visualization profile capping polygon count at 150,000 faces for web/GLB delivery.",
    isBuiltin: true,
    config: {
      requireWatertight: false,
      requireConsistentWinding: true,
      maxNonManifoldEdges: 0,
      maxBoundaryEdges: 64,
      maxDegenerateFaces: 0,
      maxNanVerts: 0,
      minWallThicknessMm: null,
      maxFaceCount: 150_000,
      maxLintWarnings: 5,
      failOnIntersectingContacts: false,
      exportFormats: ["png", "glb"],
    },
  },
];

export function seedBuiltinProfiles(db: Database): void {
  const now = new Date().toISOString();
  const stmt = db.query(
    `INSERT OR IGNORE INTO df_profiles (id, name, version, description, config_json, is_builtin, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`,
  );
  for (const p of BUILTIN_PROFILES) {
    stmt.run(
      `builtin-${p.name}`,
      p.name,
      p.version,
      p.description,
      JSON.stringify(p.config),
      now,
    );
  }
}

export function listProfiles(db: Database): QualityProfile[] {
  seedBuiltinProfiles(db);
  const rows = db
    .query<
      {
        id: string;
        name: string;
        version: string;
        description: string;
        config_json: string;
        is_builtin: number;
        created_at: string;
      },
      []
    >("SELECT * FROM df_profiles ORDER BY is_builtin DESC, name ASC")
    .all();

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    version: r.version,
    description: r.description,
    config: JSON.parse(r.config_json) as QualityProfileConfig,
    isBuiltin: r.is_builtin === 1,
    createdAt: r.created_at,
  }));
}

export function getProfile(
  db: Database,
  name: string,
): QualityProfile | null {
  seedBuiltinProfiles(db);
  const row = db
    .query<
      {
        id: string;
        name: string;
        version: string;
        description: string;
        config_json: string;
        is_builtin: number;
        created_at: string;
      },
      [string]
    >("SELECT * FROM df_profiles WHERE name = ? LIMIT 1")
    .get(name);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    description: row.description,
    config: JSON.parse(row.config_json) as QualityProfileConfig,
    isBuiltin: row.is_builtin === 1,
    createdAt: row.created_at,
  };
}

export function saveCustomProfile(
  db: Database,
  input: {
    name: string;
    version?: string;
    description: string;
    config: QualityProfileConfig;
  },
): QualityProfile {
  const id = `custom-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.query(
    `INSERT INTO df_profiles (id, name, version, description, config_json, is_builtin, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)
     ON CONFLICT(name) DO UPDATE SET
       version = excluded.version,
       description = excluded.description,
       config_json = excluded.config_json`,
  ).run(
    id,
    input.name.trim(),
    input.version?.trim() || "1.0.0",
    input.description.trim(),
    JSON.stringify(input.config),
    now,
  );
  return getProfile(db, input.name.trim())!;
}
