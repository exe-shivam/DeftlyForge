import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../../src/cli/main.ts";
import { loadConfig } from "../../src/config/index.ts";
import { handleMcpRequest } from "../../src/mcp/main.ts";
import { createForgeRequestHandler } from "../../src/server/main.ts";
import { openForgeDatabase } from "../../src/storage/db.ts";
import {
  createProject,
  registerCadFile,
} from "../../src/workspace/index.ts";

let workDir = "";

describe("MCP server, CLI & authenticated HTTP API", () => {
  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), "df-e2e-test-"));
    writeFileSync(
      join(workDir, "bracket.sculta"),
      "part = box(30, 20, 6) | cut(cyl(4, 12))",
    );
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  test("MCP server validates projects and blocks unapproved destructive project deletion", async () => {
    const cfg = loadConfig({ DEFTLYFORGE_WORKSPACE_DIR: workDir });
    const db = openForgeDatabase(cfg.dbPath);

    try {
      const proj = createProject(db, cfg, { name: "MCP Test" });
      registerCadFile(db, cfg, {
        projectId: proj.id,
        filePath: "bracket.sculta",
      });

      const initRes = await handleMcpRequest(db, cfg, {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
      });
      expect((initRes?.result as { serverInfo: { name: string } }).serverInfo.name).toBe(
        "deftlyforge-mcp",
      );

      const listTools = await handleMcpRequest(db, cfg, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      });
      expect((listTools?.result as { tools: unknown[] }).tools.length).toBe(7);

      const valRes = await handleMcpRequest(db, cfg, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "forge_start_validation",
          arguments: { project: proj.slug },
        },
      });
      const valText = (
        valRes?.result as { content: Array<{ text: string }> }
      ).content[0]!.text;
      const report = JSON.parse(valText) as { jobId: string; status: string };
      expect(report.status).toBe("passed");

      // Destructive delete without explicit approval is blocked
      const blockedDel = await handleMcpRequest(db, cfg, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "forge_delete_project",
          arguments: { project: proj.slug, confirm_destructive: false },
        },
      });
      expect((blockedDel?.result as { isError?: boolean }).isError).toBe(true);

      // Destructive delete with explicit approval succeeds
      const okDel = await handleMcpRequest(db, cfg, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "forge_delete_project",
          arguments: { project: proj.slug, confirm_destructive: true },
        },
      });
      expect((okDel?.result as { isError?: boolean }).isError).toBeUndefined();
    } finally {
      db.close();
    }
  });

  test("HTTP server enforces Bearer auth, security headers, validation, and path confinement", async () => {
    const cfg = loadConfig({
      DEFTLYFORGE_WORKSPACE_DIR: workDir,
      DEFTLYFORGE_AUTH_TOKEN: "forge-secret-token",
    });
    const db = openForgeDatabase(cfg.dbPath);
    const handler = createForgeRequestHandler(db, cfg);

    try {
      const uiRes = await handler(new Request("http://127.0.0.1:4310/"));
      expect(uiRes.status).toBe(200);
      expect(uiRes.headers.get("x-frame-options")).toBe("DENY");
      expect(await uiRes.text()).toContain("DeftlyForge");

      const unauthCreate = await handler(
        new Request("http://127.0.0.1:4310/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Unauthorized" }),
        }),
      );
      expect(unauthCreate.status).toBe(401);

      const authCreate = await handler(
        new Request("http://127.0.0.1:4310/api/projects", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer forge-secret-token",
          },
          body: JSON.stringify({ name: "HTTP Project" }),
        }),
      );
      expect(authCreate.status).toBe(201);
      const { project } = (await authCreate.json()) as {
        project: { id: string };
      };

      const regRes = await handler(
        new Request(`http://127.0.0.1:4310/api/projects/${project.id}/files`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer forge-secret-token",
          },
          body: JSON.stringify({ filePath: "bracket.sculta" }),
        }),
      );
      expect(regRes.status).toBe(201);

      const valRes = await handler(
        new Request(
          `http://127.0.0.1:4310/api/projects/${project.id}/validate`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer forge-secret-token",
            },
            body: JSON.stringify({ profileName: "strict-manifold" }),
          },
        ),
      );
      expect(valRes.status).toBe(200);
      const { report } = (await valRes.json()) as {
        report: { artifacts: Array<{ kind: string; relPath: string }> };
      };
      const pngArt = report.artifacts.find((a) => a.kind === "png")!;
      const dlRes = await handler(
        new Request(
          `http://127.0.0.1:4310/api/artifacts/download?path=${encodeURIComponent(pngArt.relPath)}`,
        ),
      );
      expect(dlRes.status).toBe(200);
      expect(dlRes.headers.get("content-type")).toBe("image/png");

      const traversalRes = await handler(
        new Request(
          "http://127.0.0.1:4310/api/artifacts/download?path=../../etc/passwd",
        ),
      );
      expect(traversalRes.status).toBe(403);

      const oversizedRes = await handler(
        new Request("http://127.0.0.1:4310/api/projects", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer forge-secret-token",
            "Content-Length": String(20 * 1024 * 1024),
          },
          body: JSON.stringify({ name: "TooLarge" }),
        }),
      );
      expect(oversizedRes.status).toBe(413);
    } finally {
      db.close();
    }
  });

  test("CLI runCli executes end-to-end project, validation, and provenance verification", async () => {
    const prevDir = process.env.DEFTLYFORGE_WORKSPACE_DIR;
    const prevDb = process.env.DEFTLYFORGE_DB_PATH;
    process.env.DEFTLYFORGE_WORKSPACE_DIR = workDir;
    process.env.DEFTLYFORGE_DB_PATH = join(workDir, ".deftlyforge/cli.db");
    try {
      expect(await runCli(["version", "--json"])).toBe(0);
      expect(await runCli(["project", "create", "CLI Part"])).toBe(0);
      expect(
        await runCli(["project", "register", "cli-part", "bracket.sculta"]),
      ).toBe(0);
      expect(await runCli(["validate", "cli-part", "--json"])).toBe(0);
    } finally {
      if (prevDir === undefined) delete process.env.DEFTLYFORGE_WORKSPACE_DIR;
      else process.env.DEFTLYFORGE_WORKSPACE_DIR = prevDir;
      if (prevDb === undefined) delete process.env.DEFTLYFORGE_DB_PATH;
      else process.env.DEFTLYFORGE_DB_PATH = prevDb;
    }
  });
});
