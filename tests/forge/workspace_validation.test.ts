import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/config/index.ts";
import { verifyProvenanceManifest } from "../../src/provenance/index.ts";
import { openForgeDatabase, runMigrations } from "../../src/storage/db.ts";
import {
  formatJobReportMarkdown,
  runValidationJob,
} from "../../src/validation/pipeline.ts";
import { saveCustomProfile } from "../../src/validation/profiles.ts";
import {
  createProject,
  registerCadFile,
} from "../../src/workspace/index.ts";

let workDir = "";

describe("workspace, validation pipeline & provenance", () => {
  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), "df-val-test-"));
    writeFileSync(
      join(workDir, "flange.sculta"),
      `flange = box(40, 40, 6) | cut(cyl(8, 12))`,
    );
    writeFileSync(join(workDir, "broken.sculta"), `bad = unknown_fn(1, 2)`);
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  test("runs migrations idempotently, validates CAD via Sculta WASM, exports artifacts, and verifies provenance", async () => {
    const cfg = loadConfig({ DEFTLYFORGE_WORKSPACE_DIR: workDir });
    const db = openForgeDatabase(cfg.dbPath);

    try {
      const secondRun = runMigrations(db);
      expect(secondRun.length).toBe(0);

      const proj = createProject(db, cfg, {
        name: "Flange Assembly",
        unit: "mm",
        defaultProfile: "strict-manifold",
      });
      const reg = registerCadFile(db, cfg, {
        projectId: proj.id,
        filePath: "flange.sculta",
      });
      expect(reg.format).toBe("sculta");
      expect(reg.sha256.length).toBe(64);

      const report = await runValidationJob(db, cfg, {
        projectId: proj.id,
        profileName: "strict-manifold",
      });
      expect(report.status).toBe("passed");
      expect(report.filesChecked).toBe(1);
      expect(report.files[0]?.watertight).toBe(true);
      expect(report.files[0]?.volume).toBeGreaterThan(0);
      expect(report.artifacts.some((a) => a.kind === "png")).toBe(true);
      expect(report.artifacts.some((a) => a.kind === "step")).toBe(true);
      expect(report.artifacts.some((a) => a.kind === "glb")).toBe(true);

      const md = formatJobReportMarkdown(report);
      expect(md).toContain("DeftlyForge Engineering Validation Report");
      expect(md).toContain(report.provenance.manifestSha256);

      const verified = verifyProvenanceManifest(report.provenance, cfg);
      expect(verified.valid).toBe(true);
      expect(verified.digestMatches).toBe(true);

      // Tamper with exported GLB and verify provenance catches it
      const glbArt = report.artifacts.find((a) => a.kind === "glb")!;
      const glbAbs = join(workDir, glbArt.relPath);
      const orig = readFileSync(glbAbs);
      writeFileSync(glbAbs, Buffer.concat([orig, Buffer.from([0x00])]));

      const tampered = verifyProvenanceManifest(report.provenance, cfg);
      expect(tampered.valid).toBe(false);
      expect(tampered.hashMismatches).toContain(glbArt.relPath);
    } finally {
      db.close();
    }
  });

  test("records EVALUATION_FAILED on malformed Sculta script and enforces custom profile thresholds", async () => {
    const cfg = loadConfig({ DEFTLYFORGE_WORKSPACE_DIR: workDir });
    const db = openForgeDatabase(cfg.dbPath);

    try {
      const proj = createProject(db, cfg, { name: "Broken Part" });
      registerCadFile(db, cfg, {
        projectId: proj.id,
        filePath: "broken.sculta",
      });

      const failedReport = await runValidationJob(db, cfg, {
        projectId: proj.id,
      });
      expect(failedReport.status).toBe("failed");
      expect(
        failedReport.diagnostics.some((d) => d.code === "EVALUATION_FAILED"),
      ).toBe(true);

      // Custom profile with impossible face cap triggers FACE_COUNT_EXCEEDED
      saveCustomProfile(db, {
        name: "tiny-face-cap",
        description: "Test cap",
        config: {
          requireWatertight: true,
          requireConsistentWinding: true,
          maxNonManifoldEdges: 0,
          maxBoundaryEdges: 0,
          maxDegenerateFaces: 0,
          maxNanVerts: 0,
          minWallThicknessMm: null,
          maxFaceCount: 2,
          maxLintWarnings: 0,
          failOnIntersectingContacts: true,
          exportFormats: ["glb"],
        },
      });

      const proj2 = createProject(db, cfg, { name: "Tiny Cap Check" });
      registerCadFile(db, cfg, {
        projectId: proj2.id,
        filePath: "flange.sculta",
      });
      const capReport = await runValidationJob(db, cfg, {
        projectId: proj2.id,
        profileName: "tiny-face-cap",
      });
      expect(capReport.status).toBe("failed");
      expect(
        capReport.diagnostics.some((d) => d.code === "FACE_COUNT_EXCEEDED"),
      ).toBe(true);
    } finally {
      db.close();
    }
  });
});
