import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/config/index.ts";
import {
  compareRevisions,
  registerRevision,
} from "../../src/revisions/index.ts";
import {
  addReviewComment,
  getReviewHistory,
  requestReview,
  transitionReview,
} from "../../src/reviews/index.ts";
import { openForgeDatabase } from "../../src/storage/db.ts";
import { runValidationJob } from "../../src/validation/pipeline.ts";
import {
  createProject,
  registerCadFile,
} from "../../src/workspace/index.ts";

let workDir = "";

describe("revisions comparison & engineering review workflow", () => {
  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), "df-rev-test-"));
    writeFileSync(join(workDir, "block.sculta"), "part = box(20, 20, 10)");
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  test("compares revisions accurately and enforces immutable review transitions", async () => {
    const cfg = loadConfig({ DEFTLYFORGE_WORKSPACE_DIR: workDir });
    const db = openForgeDatabase(cfg.dbPath);

    try {
      const proj = createProject(db, cfg, { name: "Block Housing" });
      registerCadFile(db, cfg, {
        projectId: proj.id,
        filePath: "block.sculta",
      });
      const job1 = await runValidationJob(db, cfg, { projectId: proj.id });
      const rev1 = registerRevision(db, {
        projectId: proj.id,
        label: "v1.0",
        jobId: job1.jobId,
      });

      // Modify CAD input for v2.0
      writeFileSync(
        join(workDir, "block.sculta"),
        "part = box(30, 20, 10) | cut(cyl(4, 15))",
      );
      registerCadFile(db, cfg, {
        projectId: proj.id,
        filePath: "block.sculta",
      });
      const job2 = await runValidationJob(db, cfg, { projectId: proj.id });
      const rev2 = registerRevision(db, {
        projectId: proj.id,
        label: "v2.0",
        jobId: job2.jobId,
        parentRevisionId: rev1.id,
      });

      const cmp = compareRevisions(db, rev1.id, rev2.id);
      expect(cmp.baseLabel).toBe("v1.0");
      expect(cmp.targetLabel).toBe("v2.0");
      expect(cmp.fileDeltas[0]?.status).toBe("changed");
      expect(cmp.fileDeltas[0]?.deltaVolume).not.toBe(0);
      expect(cmp.changedArtifacts.modified.length).toBeGreaterThan(0);
      expect(cmp.equivalenceDisclaimer).toContain(
        "do not guarantee full topological",
      );

      // Review workflow
      const review = requestReview(db, {
        projectId: proj.id,
        revisionId: rev2.id,
        requester: "shivam",
        reviewer: "lead-reviewer",
        comment: "Please verify mounting bore clearance.",
      });
      expect(review.status).toBe("pending_review");

      addReviewComment(db, {
        reviewId: review.id,
        actor: "shivam",
        comment: "Updated STEP export attached.",
      });

      // Wrong reviewer blocked
      expect(() =>
        transitionReview(db, {
          reviewId: review.id,
          actor: "unauthorized-user",
          toStatus: "approved",
          comment: "LGTM",
        }),
      ).toThrow("Permission denied");

      // Assigned reviewer approves
      const approved = transitionReview(db, {
        reviewId: review.id,
        actor: "lead-reviewer",
        toStatus: "approved",
        comment: "Watertight and bore dimensions verified.",
      });
      expect(approved.status).toBe("approved");

      // Invalid transition approved -> rejected blocked
      expect(() =>
        transitionReview(db, {
          reviewId: review.id,
          actor: "lead-reviewer",
          toStatus: "rejected",
          comment: "Too late",
        }),
      ).toThrow("Invalid review status transition");

      const history = getReviewHistory(db, review.id);
      expect(history.length).toBe(3);
      expect(history[0]?.event_type).toBe("review_requested");
      expect(history[1]?.event_type).toBe("comment");
      expect(history[2]?.event_type).toBe("status_approved");
    } finally {
      db.close();
    }
  });
});
