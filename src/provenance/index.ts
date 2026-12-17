import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DeftlyForgeConfig } from "../config/index.ts";
import type { QualityProfileConfig } from "../validation/profiles.ts";

export interface ProvenanceInputEntry {
  relPath: string;
  sha256: string;
  sizeBytes: number;
}

export interface ProvenanceOutputEntry {
  kind: string;
  relPath: string;
  sha256: string;
  sizeBytes: number;
}

export interface ProvenanceManifest {
  schemaVersion: "1.0";
  jobId: string;
  projectId: string;
  engineVersion: string;
  wasmSha256: string;
  profileName: string;
  profileSnapshot: QualityProfileConfig;
  inputs: ProvenanceInputEntry[];
  outputs: ProvenanceOutputEntry[];
  createdAt: string;
  manifestSha256: string;
}

export function computeManifestDigest(
  body: Omit<ProvenanceManifest, "manifestSha256">,
): string {
  const canonical = JSON.stringify(body);
  return createHash("sha256").update(canonical).digest("hex");
}

export function createProvenanceRecord(
  db: Database,
  params: {
    jobId: string;
    projectId: string;
    engineVersion: string;
    wasmSha256: string;
    profileName: string;
    profileSnapshot: QualityProfileConfig;
    inputs: ProvenanceInputEntry[];
    outputs: ProvenanceOutputEntry[];
    createdAt?: string;
  },
): ProvenanceManifest {
  const createdAt = params.createdAt ?? new Date().toISOString();
  const base: Omit<ProvenanceManifest, "manifestSha256"> = {
    schemaVersion: "1.0",
    jobId: params.jobId,
    projectId: params.projectId,
    engineVersion: params.engineVersion,
    wasmSha256: params.wasmSha256,
    profileName: params.profileName,
    profileSnapshot: params.profileSnapshot,
    inputs: params.inputs,
    outputs: params.outputs,
    createdAt,
  };
  const manifestSha256 = computeManifestDigest(base);

  db.query(
    `INSERT INTO df_provenance (
       id, job_id, project_id, input_hashes_json, output_hashes_json,
       engine_version, wasm_sha256, profile_snapshot_json, manifest_sha256, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    params.jobId,
    params.projectId,
    JSON.stringify(params.inputs),
    JSON.stringify(params.outputs),
    params.engineVersion,
    params.wasmSha256,
    JSON.stringify({ name: params.profileName, config: params.profileSnapshot }),
    manifestSha256,
    createdAt,
  );

  return { ...base, manifestSha256 };
}

export function getProvenanceByJob(
  db: Database,
  jobId: string,
): ProvenanceManifest | null {
  const row = db
    .query<
      {
        job_id: string;
        project_id: string;
        input_hashes_json: string;
        output_hashes_json: string;
        engine_version: string;
        wasm_sha256: string;
        profile_snapshot_json: string;
        manifest_sha256: string;
        created_at: string;
      },
      [string]
    >("SELECT * FROM df_provenance WHERE job_id = ? LIMIT 1")
    .get(jobId);
  if (!row) return null;

  const snap = JSON.parse(row.profile_snapshot_json) as {
    name: string;
    config: QualityProfileConfig;
  };
  return {
    schemaVersion: "1.0",
    jobId: row.job_id,
    projectId: row.project_id,
    engineVersion: row.engine_version,
    wasmSha256: row.wasm_sha256,
    profileName: snap.name,
    profileSnapshot: snap.config,
    inputs: JSON.parse(row.input_hashes_json) as ProvenanceInputEntry[],
    outputs: JSON.parse(row.output_hashes_json) as ProvenanceOutputEntry[],
    createdAt: row.created_at,
    manifestSha256: row.manifest_sha256,
  };
}

export function verifyProvenanceManifest(
  manifest: ProvenanceManifest,
  config: DeftlyForgeConfig,
): {
  valid: boolean;
  digestMatches: boolean;
  missingFiles: string[];
  hashMismatches: string[];
} {
  const { manifestSha256, ...rest } = manifest;
  const expectedDigest = computeManifestDigest(rest);
  const digestMatches = expectedDigest === manifestSha256;

  const missingFiles: string[] = [];
  const hashMismatches: string[] = [];

  for (const item of [...manifest.inputs, ...manifest.outputs]) {
    const abs = resolve(config.workspaceRoot, item.relPath);
    if (!existsSync(abs)) {
      missingFiles.push(item.relPath);
      continue;
    }
    const actual = createHash("sha256")
      .update(readFileSync(abs))
      .digest("hex");
    if (actual !== item.sha256) {
      hashMismatches.push(item.relPath);
    }
  }

  return {
    valid:
      digestMatches && missingFiles.length === 0 && hashMismatches.length === 0,
    digestMatches,
    missingFiles,
    hashMismatches,
  };
}
