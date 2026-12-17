import type { Database } from "bun:sqlite";
import type { ProvenanceOutputEntry } from "../provenance/index.ts";
import { recordAudit } from "../security/index.ts";
import type { FileGeometrySummary } from "../validation/pipeline.ts";

export interface RevisionSnapshot {
  status: string;
  profileName: string;
  errorCount: number;
  warningCount: number;
  files: FileGeometrySummary[];
  artifacts: Array<{ kind: string; relPath: string; sha256: string }>;
}

export interface RevisionRecord {
  id: string;
  project_id: string;
  label: string;
  job_id: string;
  parent_revision_id: string | null;
  metadata_json: string;
  created_at: string;
}

export interface FileGeometryDelta {
  relPath: string;
  status: "added" | "removed" | "changed" | "metadata_unchanged";
  deltaVerts: number | null;
  deltaFaces: number | null;
  deltaVolume: number | null;
  deltaSurfaceArea: number | null;
  watertightBefore: boolean | null;
  watertightAfter: boolean | null;
}

export interface RevisionComparison {
  baseRevisionId: string;
  baseLabel: string;
  targetRevisionId: string;
  targetLabel: string;
  validationStatusChange: { from: string; to: string };
  errorDelta: number;
  warningDelta: number;
  fileDeltas: FileGeometryDelta[];
  changedArtifacts: {
    added: string[];
    removed: string[];
    modified: string[];
    unchanged: string[];
  };
  equivalenceDisclaimer: string;
  summaryText: string;
}

export function registerRevision(
  db: Database,
  input: {
    projectId: string;
    label: string;
    jobId: string;
    parentRevisionId?: string | null;
    actor?: string;
  },
): RevisionRecord {
  const job = db
    .query<
      {
        id: string;
        project_id: string;
        profile_name: string;
        status: string;
        summary_json: string;
      },
      [string, string]
    >(
      "SELECT id, project_id, profile_name, status, summary_json FROM df_jobs WHERE id = ? AND project_id = ? LIMIT 1",
    )
    .get(input.jobId, input.projectId);

  if (!job) {
    throw new Error(
      `Validation job "${input.jobId}" not found for project "${input.projectId}"`,
    );
  }

  const parsedSummary = JSON.parse(job.summary_json || "{}") as {
    errorCount?: number;
    warningCount?: number;
    files?: FileGeometrySummary[];
  };

  const artifacts = db
    .query<
      { kind: string; rel_path: string; sha256: string },
      [string]
    >("SELECT kind, rel_path, sha256 FROM df_artifacts WHERE job_id = ?")
    .all(job.id)
    .map((a) => ({ kind: a.kind, relPath: a.rel_path, sha256: a.sha256 }));

  const snapshot: RevisionSnapshot = {
    status: job.status,
    profileName: job.profile_name,
    errorCount: parsedSummary.errorCount ?? 0,
    warningCount: parsedSummary.warningCount ?? 0,
    files: parsedSummary.files ?? [],
    artifacts,
  };

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.query(
    `INSERT INTO df_revisions (id, project_id, label, job_id, parent_revision_id, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.projectId,
    input.label.trim(),
    job.id,
    input.parentRevisionId ?? null,
    JSON.stringify(snapshot),
    now,
  );

  recordAudit(db, {
    actor: input.actor ?? "cli",
    action: "revision.create",
    resourceType: "revision",
    resourceId: id,
    status: "ok",
    detail: { label: input.label.trim(), jobId: job.id },
  });

  return getRevision(db, id)!;
}

export function getRevision(db: Database, id: string): RevisionRecord | null {
  return (
    db
      .query<RevisionRecord, [string]>(
        "SELECT * FROM df_revisions WHERE id = ? LIMIT 1",
      )
      .get(id) ?? null
  );
}

export function listRevisions(db: Database, projectId: string): RevisionRecord[] {
  return db
    .query<RevisionRecord, [string]>(
      "SELECT * FROM df_revisions WHERE project_id = ? ORDER BY created_at DESC",
    )
    .all(projectId);
}

export function compareRevisions(
  db: Database,
  baseRevisionId: string,
  targetRevisionId: string,
): RevisionComparison {
  const base = getRevision(db, baseRevisionId);
  const target = getRevision(db, targetRevisionId);
  if (!base) throw new Error(`Base revision not found: ${baseRevisionId}`);
  if (!target) throw new Error(`Target revision not found: ${targetRevisionId}`);

  const baseSnap = JSON.parse(base.metadata_json) as RevisionSnapshot;
  const targetSnap = JSON.parse(target.metadata_json) as RevisionSnapshot;

  const baseFiles = new Map(baseSnap.files.map((f) => [f.relPath, f]));
  const targetFiles = new Map(targetSnap.files.map((f) => [f.relPath, f]));
  const allFileKeys = new Set([...baseFiles.keys(), ...targetFiles.keys()]);

  const fileDeltas: FileGeometryDelta[] = [];
  for (const relPath of [...allFileKeys].sort()) {
    const b = baseFiles.get(relPath);
    const t = targetFiles.get(relPath);
    if (!b && t) {
      fileDeltas.push({
        relPath,
        status: "added",
        deltaVerts: t.verts,
        deltaFaces: t.faces,
        deltaVolume: t.volume,
        deltaSurfaceArea: t.surfaceArea,
        watertightBefore: null,
        watertightAfter: t.watertight,
      });
    } else if (b && !t) {
      fileDeltas.push({
        relPath,
        status: "removed",
        deltaVerts: -b.verts,
        deltaFaces: -b.faces,
        deltaVolume: -b.volume,
        deltaSurfaceArea: -b.surfaceArea,
        watertightBefore: b.watertight,
        watertightAfter: null,
      });
    } else if (b && t) {
      const dv = t.verts - b.verts;
      const df = t.faces - b.faces;
      const dVol = t.volume - b.volume;
      const dArea = t.surfaceArea - b.surfaceArea;
      const changed =
        dv !== 0 ||
        df !== 0 ||
        Math.abs(dVol) > 1e-6 ||
        Math.abs(dArea) > 1e-6 ||
        b.watertight !== t.watertight;
      fileDeltas.push({
        relPath,
        status: changed ? "changed" : "metadata_unchanged",
        deltaVerts: dv,
        deltaFaces: df,
        deltaVolume: dVol,
        deltaSurfaceArea: dArea,
        watertightBefore: b.watertight,
        watertightAfter: t.watertight,
      });
    }
  }

  const baseArt = new Map<string, string>();
  for (const a of baseSnap.artifacts) {
    const name = `${a.relPath.split("/").pop() ?? a.relPath}:${a.kind}`;
    baseArt.set(name, a.sha256);
  }
  const targetArt = new Map<string, string>();
  for (const a of targetSnap.artifacts) {
    const name = `${a.relPath.split("/").pop() ?? a.relPath}:${a.kind}`;
    targetArt.set(name, a.sha256);
  }

  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];
  const unchanged: string[] = [];

  for (const [k, sha] of targetArt) {
    const prev = baseArt.get(k);
    if (!prev) added.push(k);
    else if (prev !== sha) modified.push(k);
    else unchanged.push(k);
  }
  for (const k of baseArt.keys()) {
    if (!targetArt.has(k)) removed.push(k);
  }

  const errorDelta = targetSnap.errorCount - baseSnap.errorCount;
  const warningDelta = targetSnap.warningCount - baseSnap.warningCount;

  const summaryText = [
    `Revision ${base.label} (${baseSnap.status}) -> ${target.label} (${targetSnap.status})`,
    `Errors: ${baseSnap.errorCount} -> ${targetSnap.errorCount} (${errorDelta >= 0 ? "+" : ""}${errorDelta})`,
    `Files compared: ${fileDeltas.length}; Artifacts modified: ${modified.length}, added: ${added.length}, removed: ${removed.length}`,
  ].join(" | ");

  return {
    baseRevisionId: base.id,
    baseLabel: base.label,
    targetRevisionId: target.id,
    targetLabel: target.label,
    validationStatusChange: { from: baseSnap.status, to: targetSnap.status },
    errorDelta,
    warningDelta,
    fileDeltas,
    changedArtifacts: { added, removed, modified, unchanged },
    equivalenceDisclaimer:
      "Metadata and hash comparison only; matching bounding boxes or face counts do not guarantee full topological or geometric equivalence.",
    summaryText,
  };
}
