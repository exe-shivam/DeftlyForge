#!/usr/bin/env bun
import type { Database } from "bun:sqlite";
import { createInterface } from "node:readline";
import { type DeftlyForgeConfig, loadConfig } from "../config/index.ts";
import { recordAudit } from "../security/index.ts";
import { openForgeDatabase } from "../storage/db.ts";
import { runValidationJob } from "../validation/pipeline.ts";
import { getProject, listProjectFiles, listProjects } from "../workspace/index.ts";
import { compareRevisions, listRevisions } from "../revisions/index.ts";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export const MCP_TOOLS = [
  {
    name: "forge_list_projects",
    description: "List all CAD projects in the confined DeftlyForge workspace.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "forge_inspect_project",
    description:
      "Inspect a CAD project's metadata, registered files, revisions, and recent validation jobs.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project ID or slug." },
      },
      required: ["project"],
    },
  },
  {
    name: "forge_start_validation",
    description:
      "Start an authorized CAD validation job for a project using a configured quality profile.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project ID or slug." },
        profile: { type: "string", description: "Optional quality profile name." },
        files: {
          type: "array",
          items: { type: "string" },
          description: "Optional relative file paths to validate.",
        },
      },
      required: ["project"],
    },
  },
  {
    name: "forge_get_job_report",
    description:
      "Retrieve validation job status, diagnostics, and summary metrics.",
    inputSchema: {
      type: "object",
      properties: {
        jobId: { type: "string", description: "Validation job UUID." },
      },
      required: ["jobId"],
    },
  },
  {
    name: "forge_list_artifacts",
    description: "List generated CAD artifacts (PNG, SVG, GLB, STEP, 3MF, STL) for a job or project.",
    inputSchema: {
      type: "object",
      properties: {
        jobId: { type: "string" },
        project: { type: "string" },
      },
    },
  },
  {
    name: "forge_compare_revisions",
    description:
      "Compare geometry metadata, validation status, and artifact hashes between two revisions.",
    inputSchema: {
      type: "object",
      properties: {
        baseRevisionId: { type: "string" },
        targetRevisionId: { type: "string" },
      },
      required: ["baseRevisionId", "targetRevisionId"],
    },
  },
  {
    name: "forge_delete_project",
    description:
      "Delete a project and its metadata records. Destructive: requires explicit confirm_destructive: true approval.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        confirm_destructive: { type: "boolean" },
      },
      required: ["project", "confirm_destructive"],
    },
  },
];

export async function handleMcpRequest(
  db: Database,
  config: DeftlyForgeConfig,
  req: JsonRpcRequest,
): Promise<JsonRpcResponse | null> {
  const id = req.id ?? null;

  if (req.method === "notifications/initialized") {
    return null;
  }

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "deftlyforge-mcp", version: "0.1.0" },
      },
    };
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (req.method === "tools/call") {
    const toolName = String(req.params?.name ?? "");
    const args = (req.params?.arguments ?? {}) as Record<string, unknown>;

    try {
      let payload: unknown;
      switch (toolName) {
        case "forge_list_projects": {
          payload = { projects: listProjects(db) };
          break;
        }
        case "forge_inspect_project": {
          const project = getProject(db, String(args.project ?? ""));
          if (!project) throw new Error("Project not found");
          const files = listProjectFiles(db, project.id);
          const revisions = listRevisions(db, project.id);
          const jobs = db
            .query<Record<string, unknown>, [string]>(
              "SELECT id, profile_name, status, started_at, finished_at, duration_ms FROM df_jobs WHERE project_id = ? ORDER BY started_at DESC LIMIT 20",
            )
            .all(project.id);
          payload = { project, files, revisions, jobs };
          break;
        }
        case "forge_start_validation": {
          const project = getProject(db, String(args.project ?? ""));
          if (!project) throw new Error("Project not found");
          const files = Array.isArray(args.files)
            ? args.files.map((x) => String(x))
            : undefined;
          payload = await runValidationJob(db, config, {
            projectId: project.id,
            profileName:
              typeof args.profile === "string" ? args.profile : undefined,
            filePaths: files,
            triggerSource: "mcp",
            actor: "mcp-agent",
          });
          break;
        }
        case "forge_get_job_report": {
          const jobId = String(args.jobId ?? "");
          const job = db
            .query<Record<string, unknown>, [string]>(
              "SELECT * FROM df_jobs WHERE id = ? LIMIT 1",
            )
            .get(jobId);
          if (!job) throw new Error(`Job not found: ${jobId}`);
          const diagnostics = db
            .query<Record<string, unknown>, [string]>(
              "SELECT * FROM df_job_diagnostics WHERE job_id = ?",
            )
            .all(jobId);
          payload = { job, diagnostics };
          break;
        }
        case "forge_list_artifacts": {
          const jobId = typeof args.jobId === "string" ? args.jobId : null;
          const projectArg =
            typeof args.project === "string" ? args.project : null;
          if (jobId) {
            payload = {
              artifacts: db
                .query<Record<string, unknown>, [string]>(
                  "SELECT * FROM df_artifacts WHERE job_id = ? ORDER BY created_at DESC",
                )
                .all(jobId),
            };
          } else if (projectArg) {
            const p = getProject(db, projectArg);
            if (!p) throw new Error("Project not found");
            payload = {
              artifacts: db
                .query<Record<string, unknown>, [string]>(
                  "SELECT * FROM df_artifacts WHERE project_id = ? ORDER BY created_at DESC LIMIT 100",
                )
                .all(p.id),
            };
          } else {
            throw new Error("Provide jobId or project");
          }
          break;
        }
        case "forge_compare_revisions": {
          payload = compareRevisions(
            db,
            String(args.baseRevisionId ?? ""),
            String(args.targetRevisionId ?? ""),
          );
          break;
        }
        case "forge_delete_project": {
          const project = getProject(db, String(args.project ?? ""));
          if (!project) throw new Error("Project not found");
          if (args.confirm_destructive !== true) {
            recordAudit(db, {
              actor: "mcp-agent",
              action: "project.delete",
              resourceType: "project",
              resourceId: project.id,
              status: "denied",
              detail: { reason: "confirm_destructive !== true" },
            });
            throw new Error(
              "Destructive action blocked: explicit user approval (confirm_destructive: true) is required.",
            );
          }
          db.query("DELETE FROM df_projects WHERE id = ?").run(project.id);
          recordAudit(db, {
            actor: "mcp-agent",
            action: "project.delete",
            resourceType: "project",
            resourceId: project.id,
            status: "ok",
          });
          payload = { deleted: true, projectId: project.id };
          break;
        }
        default:
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Unknown tool: ${toolName}` },
          };
      }

      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
        },
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let rootOverride: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--root" && args[i + 1]) {
      rootOverride = args[i + 1];
      i++;
    }
  }
  const config = loadConfig({
    ...process.env,
    ...(rootOverride ? { DEFTLYFORGE_WORKSPACE_DIR: rootOverride } : {}),
  });
  const db = openForgeDatabase(config.dbPath);

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue: Promise<void> = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      try {
        const req = JSON.parse(trimmed) as JsonRpcRequest;
        const res = await handleMcpRequest(db, config, req);
        if (res) {
          process.stdout.write(`${JSON.stringify(res)}\n`);
        }
      } catch (err) {
        const errRes: JsonRpcResponse = {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32700,
            message: err instanceof Error ? err.message : "Parse error",
          },
        };
        process.stdout.write(`${JSON.stringify(errRes)}\n`);
      }
    });
  });
}
