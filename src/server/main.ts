#!/usr/bin/env bun
import type { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { type DeftlyForgeConfig, loadConfig } from "../config/index.ts";
import { StructuredLogger } from "../logging/index.ts";
import { compareRevisions, listRevisions, registerRevision } from "../revisions/index.ts";
import { listReviews, requestReview, transitionReview } from "../reviews/index.ts";
import {
  ALLOWED_EXPORT_EXTENSIONS,
  resolveSafeWorkspacePath,
  SecurityError,
  verifyBearerAuth,
} from "../security/index.ts";
import { openForgeDatabase } from "../storage/db.ts";
import { renderWorkspaceHtml } from "../ui/page.ts";
import { runValidationJob } from "../validation/pipeline.ts";
import { listProfiles } from "../validation/profiles.ts";
import {
  createProject,
  getProject,
  listProjectFiles,
  listProjects,
  registerCadFile,
} from "../workspace/index.ts";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

function contentTypeForExt(ext: string): string {
  switch (ext) {
    case ".png":
      return "image/png";
    case ".svg":
      return "image/svg+xml";
    case ".json":
      return "application/json";
    case ".md":
      return "text/markdown; charset=utf-8";
    case ".glb":
      return "model/gltf-binary";
    default:
      return "application/octet-stream";
  }
}

export function createForgeRequestHandler(
  db: Database,
  config: DeftlyForgeConfig,
  logger: StructuredLogger = new StructuredLogger("deftlyforge-server", config.logLevel),
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (request.method === "GET" && pathname === "/") {
      return new Response(renderWorkspaceHtml(), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          ...SECURITY_HEADERS,
        },
      });
    }

    if (request.method === "GET" && pathname === "/api/health") {
      return jsonResponse({ status: "ok", product: "DeftlyForge" });
    }

    if (request.method !== "GET") {
      const authorized = verifyBearerAuth(
        request.headers.get("authorization"),
        config.authToken,
      );
      if (!authorized) {
        return jsonResponse({ error: "Unauthorized" }, 401);
      }
      const contentLength = Number.parseInt(
        request.headers.get("content-length") || "0",
        10,
      );
      if (Number.isFinite(contentLength) && contentLength > config.maxInputBytes) {
        return jsonResponse(
          { error: "Payload too large", code: "INPUT_TOO_LARGE" },
          413,
        );
      }
    }

    try {
      if (request.method === "GET" && pathname === "/api/profiles") {
        return jsonResponse({ profiles: listProfiles(db) });
      }

      if (request.method === "GET" && pathname === "/api/projects") {
        return jsonResponse({ projects: listProjects(db) });
      }

      if (request.method === "POST" && pathname === "/api/projects") {
        const body = (await request.json()) as {
          name?: string;
          unit?: "mm" | "cm" | "m" | "in";
          defaultProfile?: string;
        };
        if (!body.name?.trim()) {
          return jsonResponse({ error: "Project name is required" }, 400);
        }
        const project = createProject(db, config, {
          name: body.name,
          unit: body.unit,
          defaultProfile: body.defaultProfile,
          actor: "http",
        });
        return jsonResponse({ project }, 201);
      }

      const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (request.method === "GET" && projectMatch) {
        const proj = getProject(db, decodeURIComponent(projectMatch[1]!));
        if (!proj) return jsonResponse({ error: "Project not found" }, 404);
        const files = listProjectFiles(db, proj.id);
        const jobs = db
          .query<Record<string, unknown>, [string]>(
            "SELECT * FROM df_jobs WHERE project_id = ? ORDER BY started_at DESC LIMIT 50",
          )
          .all(proj.id);
        const artifacts = db
          .query<Record<string, unknown>, [string]>(
            "SELECT * FROM df_artifacts WHERE project_id = ? ORDER BY created_at DESC LIMIT 100",
          )
          .all(proj.id);
        const revisions = listRevisions(db, proj.id);
        const reviews = listReviews(db, proj.id);
        return jsonResponse({ project: proj, files, jobs, artifacts, revisions, reviews });
      }

      const filesMatch = pathname.match(/^\/api\/projects\/([^/]+)\/files$/);
      if (request.method === "POST" && filesMatch) {
        const proj = getProject(db, decodeURIComponent(filesMatch[1]!));
        if (!proj) return jsonResponse({ error: "Project not found" }, 404);
        const body = (await request.json()) as { filePath?: string };
        if (!body.filePath?.trim()) {
          return jsonResponse({ error: "filePath is required" }, 400);
        }
        const file = registerCadFile(db, config, {
          projectId: proj.id,
          filePath: body.filePath,
          actor: "http",
        });
        return jsonResponse({ file }, 201);
      }

      const validateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/validate$/);
      if (request.method === "POST" && validateMatch) {
        const proj = getProject(db, decodeURIComponent(validateMatch[1]!));
        if (!proj) return jsonResponse({ error: "Project not found" }, 404);
        const body = (await request.json().catch(() => ({}))) as {
          profileName?: string;
        };
        const report = await runValidationJob(db, config, {
          projectId: proj.id,
          profileName: body.profileName,
          triggerSource: "http",
          actor: "http",
        });
        return jsonResponse({ report });
      }

      if (request.method === "POST" && pathname === "/api/revisions") {
        const body = (await request.json()) as {
          projectId?: string;
          label?: string;
          jobId?: string;
        };
        if (!body.projectId || !body.label || !body.jobId) {
          return jsonResponse(
            { error: "projectId, label, and jobId are required" },
            400,
          );
        }
        const revision = registerRevision(db, {
          projectId: body.projectId,
          label: body.label,
          jobId: body.jobId,
          actor: "http",
        });
        return jsonResponse({ revision }, 201);
      }

      if (request.method === "GET" && pathname === "/api/revisions/compare") {
        const base = url.searchParams.get("base");
        const target = url.searchParams.get("target");
        if (!base || !target) {
          return jsonResponse({ error: "base and target query params required" }, 400);
        }
        return jsonResponse({ comparison: compareRevisions(db, base, target) });
      }

      if (request.method === "POST" && pathname === "/api/reviews") {
        const body = (await request.json()) as {
          projectId?: string;
          revisionId?: string;
          requester?: string;
          reviewer?: string;
          comment?: string;
        };
        if (!body.projectId || !body.revisionId || !body.requester) {
          return jsonResponse(
            { error: "projectId, revisionId, and requester are required" },
            400,
          );
        }
        const review = requestReview(db, {
          projectId: body.projectId,
          revisionId: body.revisionId,
          requester: body.requester,
          reviewer: body.reviewer,
          comment: body.comment,
        });
        return jsonResponse({ review }, 201);
      }

      const reviewDecisionMatch = pathname.match(/^\/api\/reviews\/([^/]+)\/decision$/);
      if (request.method === "POST" && reviewDecisionMatch) {
        const body = (await request.json()) as {
          actor?: string;
          toStatus?: "approved" | "rejected";
          comment?: string;
        };
        if (!body.actor || !body.toStatus || !body.comment) {
          return jsonResponse(
            { error: "actor, toStatus, and comment are required" },
            400,
          );
        }
        const review = transitionReview(db, {
          reviewId: decodeURIComponent(reviewDecisionMatch[1]!),
          actor: body.actor,
          toStatus: body.toStatus,
          comment: body.comment,
        });
        return jsonResponse({ review });
      }

      if (request.method === "GET" && pathname === "/api/artifacts/download") {
        const relPath = url.searchParams.get("path");
        if (!relPath) {
          return jsonResponse({ error: "path query parameter required" }, 400);
        }
        const abs = resolveSafeWorkspacePath(config.workspaceRoot, relPath, {
          mustExist: true,
          allowedExtensions: ALLOWED_EXPORT_EXTENSIONS,
        });
        const bytes = readFileSync(abs);
        const ext = extname(abs).toLowerCase();
        return new Response(bytes, {
          status: 200,
          headers: {
            "Content-Type": contentTypeForExt(ext),
            ...SECURITY_HEADERS,
          },
        });
      }

      return jsonResponse({ error: "Not found" }, 404);
    } catch (err) {
      if (err instanceof SecurityError) {
        logger.warn("Security rejection", { code: err.code, message: err.message });
        return jsonResponse({ error: err.message, code: err.code }, 403);
      }
      logger.error("Request error", {
        message: err instanceof Error ? err.message : String(err),
      });
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Internal error" },
        400,
      );
    }
  };
}

if (import.meta.main) {
  const config = loadConfig();
  const logger = new StructuredLogger("deftlyforge-server", config.logLevel);
  const db = openForgeDatabase(config.dbPath);
  const handler = createForgeRequestHandler(db, config, logger);
  const server = Bun.serve({
    hostname: config.bindHost,
    port: config.bindPort,
    fetch: handler,
  });
  logger.info("DeftlyForge server listening", {
    url: `http://${server.hostname}:${server.port}`,
  });
}
