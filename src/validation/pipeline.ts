import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import type { DeftlyForgeConfig } from "../config/index.ts";
import {
  type EngineEvalResult,
  evaluateCadInput,
  getEngineMetadata,
} from "../engine/sculta.ts";
import {
  createProvenanceRecord,
  type ProvenanceInputEntry,
  type ProvenanceManifest,
  type ProvenanceOutputEntry,
} from "../provenance/index.ts";
import {
  assertInputSizeWithinLimit,
  recordAudit,
  resolveSafeWorkspacePath,
  sanitizeArtifactName,
} from "../security/index.ts";
import {
  type CadFileRecord,
  getProject,
  listProjectFiles,
} from "../workspace/index.ts";
import { getProfile, type QualityProfileConfig } from "./profiles.ts";

export type DiagnosticSeverity = "error" | "warn" | "info";

export interface ValidationDiagnostic {
  filePath: string;
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  metrics?: Record<string, unknown>;
}

export interface FileGeometrySummary {
  relPath: string;
  verts: number;
  edges: number;
  faces: number;
  tris: number;
  watertight: boolean;
  nonManifoldEdges: number;
  boundaryEdges: number;
  consistentWinding: boolean;
  degenerateFaces: number;
  nanVerts: number;
  genus: number;
  volume: number;
  surfaceArea: number;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  size: [number, number, number];
  minWallThicknessMm: number | null;
  lintWarnings: number;
}

export interface ValidationJobReport {
  jobId: string;
  projectId: string;
  projectSlug: string;
  profileName: string;
  status: "passed" | "passed_with_warnings" | "failed";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  engineVersion: string;
  wasmSha256: string;
  filesChecked: number;
  errorCount: number;
  warningCount: number;
  files: FileGeometrySummary[];
  diagnostics: ValidationDiagnostic[];
  artifacts: ProvenanceOutputEntry[];
  provenance: ProvenanceManifest;
}

export function evaluateThresholds(
  relPath: string,
  evalResult: EngineEvalResult,
  profile: QualityProfileConfig,
): { summary: FileGeometrySummary; diagnostics: ValidationDiagnostic[] } {
  const { invariants, lint, features } = evalResult.inspection;
  const diagnostics: ValidationDiagnostic[] = [];

  const minWallThicknessMm =
    features?.features?.wall_thickness &&
    typeof features.features.wall_thickness.min === "number"
      ? features.features.wall_thickness.min
      : null;

  if (profile.requireWatertight && !invariants.watertight) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "NON_WATERTIGHT",
      message: "Mesh is not watertight.",
    });
  }
  if (profile.requireConsistentWinding && !invariants.consistent_winding) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "INCONSISTENT_WINDING",
      message: "Mesh face winding is inconsistent.",
    });
  }
  if (invariants.non_manifold_edges > profile.maxNonManifoldEdges) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "NON_MANIFOLD_EDGES",
      message: `Found ${invariants.non_manifold_edges} non-manifold edge(s) (limit ${profile.maxNonManifoldEdges}).`,
      metrics: { nonManifoldEdges: invariants.non_manifold_edges },
    });
  }
  if (invariants.boundary_edges > profile.maxBoundaryEdges) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "OPEN_BOUNDARY_EDGES",
      message: `Found ${invariants.boundary_edges} boundary edge(s) (limit ${profile.maxBoundaryEdges}).`,
      metrics: { boundaryEdges: invariants.boundary_edges },
    });
  }
  if (invariants.degenerate_faces > profile.maxDegenerateFaces) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "DEGENERATE_FACES",
      message: `Found ${invariants.degenerate_faces} degenerate face(s) (limit ${profile.maxDegenerateFaces}).`,
    });
  }
  if (invariants.nan_verts > profile.maxNanVerts) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "NAN_VERTICES",
      message: `Found ${invariants.nan_verts} NaN vertices.`,
    });
  }
  if (
    profile.minWallThicknessMm !== null &&
    minWallThicknessMm !== null &&
    minWallThicknessMm < profile.minWallThicknessMm
  ) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "WALL_THICKNESS_BELOW_THRESHOLD",
      message: `Minimum wall thickness ${minWallThicknessMm.toFixed(3)} mm is below configured threshold ${profile.minWallThicknessMm} mm.`,
      metrics: {
        minWallThicknessMm,
        thresholdMm: profile.minWallThicknessMm,
      },
    });
  }
  if (profile.maxFaceCount !== null && invariants.faces > profile.maxFaceCount) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "FACE_COUNT_EXCEEDED",
      message: `Face count ${invariants.faces} exceeds limit ${profile.maxFaceCount}.`,
    });
  }

  const lintWarnings = lint.findings.filter((f) => f.severity === "warn").length;
  for (const finding of lint.findings) {
    diagnostics.push({
      filePath: relPath,
      severity: finding.severity === "warn" ? "warn" : "info",
      code: `SCULTA_LINT_${finding.code.toUpperCase()}`,
      message: `[${finding.part}] ${finding.message}`,
    });
  }

  if (lintWarnings > profile.maxLintWarnings) {
    diagnostics.push({
      filePath: relPath,
      severity: "error",
      code: "LINT_WARNINGS_EXCEEDED",
      message: `${lintWarnings} craftsmanship lint warnings exceed profile cap (${profile.maxLintWarnings}).`,
    });
  }

  if (profile.failOnIntersectingContacts) {
    for (const c of lint.contacts) {
      if (c.kind === "Intersecting") {
        diagnostics.push({
          filePath: relPath,
          severity: "error",
          code: "PART_INTERSECTION",
          message: `Parts "${c.a}" and "${c.b}" are intersecting (min_distance=${c.min_distance}).`,
        });
      }
    }
  }

  return {
    summary: {
      relPath,
      verts: invariants.verts,
      edges: invariants.edges,
      faces: invariants.faces,
      tris: invariants.tris,
      watertight: invariants.watertight,
      nonManifoldEdges: invariants.non_manifold_edges,
      boundaryEdges: invariants.boundary_edges,
      consistentWinding: invariants.consistent_winding,
      degenerateFaces: invariants.degenerate_faces,
      nanVerts: invariants.nan_verts,
      genus: invariants.genus,
      volume: invariants.volume,
      surfaceArea: invariants.surface_area,
      bboxMin: invariants.bbox_min,
      bboxMax: invariants.bbox_max,
      size: invariants.size,
      minWallThicknessMm,
      lintWarnings,
    },
    diagnostics,
  };
}

export async function runValidationJob(
  db: Database,
  config: DeftlyForgeConfig,
  input: {
    projectId: string;
    profileName?: string;
    filePaths?: string[];
    triggerSource?: "cli" | "mcp" | "http" | "batch";
    actor?: string;
  },
): Promise<ValidationJobReport> {
  const project = getProject(db, input.projectId);
  if (!project) {
    throw new Error(`Project not found: ${input.projectId}`);
  }

  const profileName = input.profileName?.trim() || project.default_profile;
  const profile = getProfile(db, profileName);
  if (!profile) {
    throw new Error(`Quality profile not found: ${profileName}`);
  }

  let targetFiles: CadFileRecord[] = listProjectFiles(db, project.id);
  if (input.filePaths && input.filePaths.length > 0) {
    const requested = new Set(input.filePaths);
    targetFiles = targetFiles.filter((f) => requested.has(f.rel_path));
  }
  if (targetFiles.length === 0) {
    throw new Error(
      `No registered CAD files found for project "${project.slug}". Register files first.`,
    );
  }

  const jobId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const engineMeta = getEngineMetadata();

  db.query(
    `INSERT INTO df_jobs (id, project_id, profile_name, status, trigger_source, started_at, engine_version, wasm_sha256, summary_json)
     VALUES (?, ?, ?, 'running', ?, ?, ?, ?, '{}')`,
  ).run(
    jobId,
    project.id,
    profile.name,
    input.triggerSource ?? "cli",
    startedAt,
    engineMeta.engineVersion,
    engineMeta.wasmSha256,
  );

  const realRoot = realpathSync(resolve(config.workspaceRoot));
  const artifactDir = resolve(
    realRoot,
    ".deftlyforge",
    "artifacts",
    jobId,
  );
  mkdirSync(artifactDir, { recursive: true });

  const inputs: ProvenanceInputEntry[] = [];
  const outputs: ProvenanceOutputEntry[] = [];
  const files: FileGeometrySummary[] = [];
  const diagnostics: ValidationDiagnostic[] = [];

  for (const file of targetFiles) {
    const absPath = resolveSafeWorkspacePath(config.workspaceRoot, file.rel_path, {
      mustExist: true,
    });
    const bytes = readFileSync(absPath);
    assertInputSizeWithinLimit(bytes.byteLength, config.maxInputBytes, file.rel_path);
    const inputSha256 = createHash("sha256").update(bytes).digest("hex");
    inputs.push({
      relPath: file.rel_path,
      sha256: inputSha256,
      sizeBytes: bytes.byteLength,
    });

    try {
      const evalResult = await evaluateCadInput({
        filePath: absPath,
        bytes,
        unit: project.unit,
        strict: profile.config.requireWatertight,
        timeoutMs: config.jobTimeoutMs,
        exportFormats: profile.config.exportFormats,
      });

      const evaluated = evaluateThresholds(
        file.rel_path,
        evalResult,
        profile.config,
      );
      files.push(evaluated.summary);
      diagnostics.push(...evaluated.diagnostics);

      const safeStem = sanitizeArtifactName(
        basename(file.rel_path).replace(/\.[^.]+$/, ""),
      );
      for (const [fmt, outBytes] of Object.entries(evalResult.exports)) {
        const outName = `${safeStem}.${fmt}`;
        const outAbs = join(artifactDir, outName);
        writeFileSync(outAbs, outBytes);
        const outRel = relative(
          realpathSync(resolve(config.workspaceRoot)),
          outAbs,
        );
        const outSha = createHash("sha256").update(outBytes).digest("hex");
        outputs.push({
          kind: fmt,
          relPath: outRel,
          sha256: outSha,
          sizeBytes: outBytes.byteLength,
        });
        db.query(
          `INSERT INTO df_artifacts (id, job_id, project_id, kind, rel_path, sha256, size_bytes, metadata_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          jobId,
          project.id,
          fmt,
          outRel,
          outSha,
          outBytes.byteLength,
          JSON.stringify({ sourceFile: file.rel_path }),
          new Date().toISOString(),
        );
      }
    } catch (err) {
      diagnostics.push({
        filePath: file.rel_path,
        severity: "error",
        code: "EVALUATION_FAILED",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (const d of diagnostics) {
    db.query(
      `INSERT INTO df_job_diagnostics (id, job_id, file_path, severity, code, message, metrics_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      jobId,
      d.filePath,
      d.severity,
      d.code,
      d.message,
      JSON.stringify(d.metrics ?? {}),
      new Date().toISOString(),
    );
  }

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warningCount = diagnostics.filter((d) => d.severity === "warn").length;
  const status: ValidationJobReport["status"] =
    errorCount > 0
      ? "failed"
      : warningCount > 0
        ? "passed_with_warnings"
        : "passed";

  const finishedAt = new Date().toISOString();
  const durationMs = Date.now() - startMs;

  const provenance = createProvenanceRecord(db, {
    jobId,
    projectId: project.id,
    engineVersion: engineMeta.engineVersion,
    wasmSha256: engineMeta.wasmSha256,
    profileName: profile.name,
    profileSnapshot: profile.config,
    inputs,
    outputs,
    createdAt: finishedAt,
  });

  const manifestAbs = join(artifactDir, "manifest.json");
  writeFileSync(manifestAbs, `${JSON.stringify(provenance, null, 2)}\n`);

  const report: ValidationJobReport = {
    jobId,
    projectId: project.id,
    projectSlug: project.slug,
    profileName: profile.name,
    status,
    startedAt,
    finishedAt,
    durationMs,
    engineVersion: engineMeta.engineVersion,
    wasmSha256: engineMeta.wasmSha256,
    filesChecked: targetFiles.length,
    errorCount,
    warningCount,
    files,
    diagnostics,
    artifacts: outputs,
    provenance,
  };

  const mdAbs = join(artifactDir, "report.md");
  writeFileSync(mdAbs, formatJobReportMarkdown(report));

  db.query(
    `UPDATE df_jobs
     SET status = ?, finished_at = ?, duration_ms = ?, summary_json = ?
     WHERE id = ?`,
  ).run(
    status,
    finishedAt,
    durationMs,
    JSON.stringify({
      filesChecked: targetFiles.length,
      errorCount,
      warningCount,
      files,
    }),
    jobId,
  );

  recordAudit(db, {
    actor: input.actor ?? input.triggerSource ?? "cli",
    action: "validation.run",
    resourceType: "job",
    resourceId: jobId,
    status: status === "failed" ? "error" : "ok",
    detail: { projectId: project.id, profileName: profile.name, status },
  });

  return report;
}

export function formatJobReportMarkdown(report: ValidationJobReport): string {
  const lines: string[] = [
    `# DeftlyForge Engineering Validation Report`,
    ``,
    `- **Job ID:** \`${report.jobId}\``,
    `- **Project:** \`${report.projectSlug}\` (\`${report.projectId}\`)`,
    `- **Profile:** \`${report.profileName}\``,
    `- **Status:** **${report.status.toUpperCase()}**`,
    `- **Engine:** Sculta WASM \`${report.engineVersion}\` (\`sha256:${report.wasmSha256.slice(0, 16)}...\`)`,
    `- **Started:** ${report.startedAt}`,
    `- **Duration:** ${report.durationMs} ms`,
    `- **Diagnostics:** ${report.errorCount} error(s), ${report.warningCount} warning(s)`,
    ``,
    `## Geometry Measurements`,
    ``,
    `| File | Verts | Faces | Watertight | Non-Manifold | Volume | Size (X x Y x Z) | Min Wall (mm) |`,
    `|---|---:|---:|:---:|---:|---:|---|---:|`,
  ];

  for (const f of report.files) {
    lines.push(
      `| \`${f.relPath}\` | ${f.verts} | ${f.faces} | ${f.watertight ? "yes" : "no"} | ${f.nonManifoldEdges} | ${f.volume.toFixed(3)} | ${f.size.map((n) => n.toFixed(2)).join(" x ")} | ${f.minWallThicknessMm !== null ? f.minWallThicknessMm.toFixed(2) : "n/a"} |`,
    );
  }

  lines.push(``, `## Diagnostics`, ``);
  if (report.diagnostics.length === 0) {
    lines.push(`No diagnostics raised.`);
  } else {
    for (const d of report.diagnostics) {
      lines.push(
        `- **[${d.severity.toUpperCase()}]** \`${d.code}\` (\`${d.filePath}\`): ${d.message}`,
      );
    }
  }

  lines.push(``, `## Provenance & Artifacts`, ``);
  lines.push(`- **Manifest SHA-256:** \`${report.provenance.manifestSha256}\``);
  for (const a of report.artifacts) {
    lines.push(
      `- \`${a.relPath}\` (${a.kind}, ${a.sizeBytes} bytes, \`sha256:${a.sha256.slice(0, 16)}...\`)`,
    );
  }
  lines.push(``);
  return lines.join("\n");
}
