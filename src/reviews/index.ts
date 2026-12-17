import type { Database } from "bun:sqlite";
import { recordAudit } from "../security/index.ts";

export type ReviewStatus =
  | "draft"
  | "pending_review"
  | "approved"
  | "rejected";

export interface ReviewRecord {
  id: string;
  project_id: string;
  revision_id: string;
  requester: string;
  reviewer: string | null;
  status: ReviewStatus;
  decision_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewEventRecord {
  id: string;
  review_id: string;
  actor: string;
  event_type: string;
  comment: string;
  from_status: string | null;
  to_status: string;
  created_at: string;
}

const VALID_TRANSITIONS: Record<ReviewStatus, Set<ReviewStatus>> = {
  draft: new Set(["pending_review"]),
  pending_review: new Set(["approved", "rejected"]),
  approved: new Set(["pending_review"]),
  rejected: new Set(["pending_review"]),
};

export function requestReview(
  db: Database,
  input: {
    projectId: string;
    revisionId: string;
    requester: string;
    reviewer?: string;
    comment?: string;
  },
): ReviewRecord {
  const rev = db
    .query<{ id: string }, [string, string]>(
      "SELECT id FROM df_revisions WHERE id = ? AND project_id = ? LIMIT 1",
    )
    .get(input.revisionId, input.projectId);
  if (!rev) {
    throw new Error(
      `Revision "${input.revisionId}" not found in project "${input.projectId}"`,
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.transaction(() => {
    db.query(
      `INSERT INTO df_reviews (id, project_id, revision_id, requester, reviewer, status, decision_notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending_review', ?, ?, ?)`,
    ).run(
      id,
      input.projectId,
      input.revisionId,
      input.requester.trim(),
      input.reviewer?.trim() ?? null,
      input.comment?.trim() ?? null,
      now,
      now,
    );

    db.query(
      `INSERT INTO df_review_events (id, review_id, actor, event_type, comment, from_status, to_status, created_at)
       VALUES (?, ?, ?, 'review_requested', ?, 'draft', 'pending_review', ?)`,
    ).run(
      crypto.randomUUID(),
      id,
      input.requester.trim(),
      input.comment?.trim() || "Submitted revision for engineering review.",
      now,
    );
  })();

  recordAudit(db, {
    actor: input.requester.trim(),
    action: "review.request",
    resourceType: "review",
    resourceId: id,
    status: "ok",
    detail: { revisionId: input.revisionId },
  });

  return getReview(db, id)!;
}

export function transitionReview(
  db: Database,
  input: {
    reviewId: string;
    actor: string;
    toStatus: "approved" | "rejected" | "pending_review";
    comment: string;
  },
): ReviewRecord {
  const existing = getReview(db, input.reviewId);
  if (!existing) {
    throw new Error(`Review not found: ${input.reviewId}`);
  }

  const allowed = VALID_TRANSITIONS[existing.status];
  if (!allowed || !allowed.has(input.toStatus)) {
    throw new Error(
      `Invalid review status transition: ${existing.status} -> ${input.toStatus}`,
    );
  }

  if (
    (input.toStatus === "approved" || input.toStatus === "rejected") &&
    existing.reviewer &&
    existing.reviewer !== input.actor.trim()
  ) {
    recordAudit(db, {
      actor: input.actor.trim(),
      action: `review.${input.toStatus}`,
      resourceType: "review",
      resourceId: existing.id,
      status: "denied",
      detail: { expectedReviewer: existing.reviewer },
    });
    throw new Error(
      `Permission denied: assigned reviewer is "${existing.reviewer}", got "${input.actor.trim()}"`,
    );
  }

  const now = new Date().toISOString();
  db.transaction(() => {
    db.query(
      `UPDATE df_reviews
       SET status = ?, reviewer = COALESCE(reviewer, ?), decision_notes = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      input.toStatus,
      input.actor.trim(),
      input.comment.trim(),
      now,
      existing.id,
    );

    db.query(
      `INSERT INTO df_review_events (id, review_id, actor, event_type, comment, from_status, to_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      existing.id,
      input.actor.trim(),
      `status_${input.toStatus}`,
      input.comment.trim(),
      existing.status,
      input.toStatus,
      now,
    );
  })();

  recordAudit(db, {
    actor: input.actor.trim(),
    action: `review.${input.toStatus}`,
    resourceType: "review",
    resourceId: existing.id,
    status: "ok",
    detail: { from: existing.status, to: input.toStatus },
  });

  return getReview(db, existing.id)!;
}

export function addReviewComment(
  db: Database,
  input: {
    reviewId: string;
    actor: string;
    comment: string;
  },
): ReviewEventRecord {
  const existing = getReview(db, input.reviewId);
  if (!existing) {
    throw new Error(`Review not found: ${input.reviewId}`);
  }
  const eventId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.query(
    `INSERT INTO df_review_events (id, review_id, actor, event_type, comment, from_status, to_status, created_at)
     VALUES (?, ?, ?, 'comment', ?, ?, ?, ?)`,
  ).run(
    eventId,
    existing.id,
    input.actor.trim(),
    input.comment.trim(),
    existing.status,
    existing.status,
    now,
  );
  return db
    .query<ReviewEventRecord, [string]>(
      "SELECT * FROM df_review_events WHERE id = ?",
    )
    .get(eventId)!;
}

export function getReview(db: Database, id: string): ReviewRecord | null {
  return (
    db
      .query<ReviewRecord, [string]>(
        "SELECT * FROM df_reviews WHERE id = ? LIMIT 1",
      )
      .get(id) ?? null
  );
}

export function listReviews(db: Database, projectId: string): ReviewRecord[] {
  return db
    .query<ReviewRecord, [string]>(
      "SELECT * FROM df_reviews WHERE project_id = ? ORDER BY updated_at DESC",
    )
    .all(projectId);
}

export function getReviewHistory(
  db: Database,
  reviewId: string,
): ReviewEventRecord[] {
  return db
    .query<ReviewEventRecord, [string]>(
      "SELECT * FROM df_review_events WHERE review_id = ? ORDER BY created_at ASC",
    )
    .all(reviewId);
}
