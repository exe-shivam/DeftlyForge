#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ScultaUnit } from "../../lib/index.d.ts";
import { loadConfig } from "../config/index.ts";
import {
  getProvenanceByJob,
  verifyProvenanceManifest,
} from "../provenance/index.ts";
import { compareRevisions, registerRevision } from "../revisions/index.ts";
import {
  listReviews,
  requestReview,
  transitionReview,
} from "../reviews/index.ts";
import { openForgeDatabase } from "../storage/db.ts";
import {
  formatJobReportMarkdown,
  runValidationJob,
} from "../validation/pipeline.ts";
import { listProfiles } from "../validation/profiles.ts";
import {
  createProject,
  getProject,
  listProjects,
  registerCadFile,
} from "../workspace/index.ts";

function parseFlags(argv: string[]): {
  positional: string[];
  flags: Record<string, string | boolean>;
} {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function printUsage(): void {
  process.stdout.write(`DeftlyForge CLI — AI-assisted CAD validation & engineering workspace
Powered by Sculta (GPL-3.0-or-later) · Deftly Solutions

USAGE:
  deftlyforge [--json] <command> [args]

COMMANDS:
  project create <name> [--unit mm] [--profile strict-manifold]
  project list
  project register <project> <filePath>
  profile list
  validate <project> [--profile <name>]
  provenance verify <jobId>
  revision create <project> <label> --job <jobId> [--parent <revId>]
  revision compare <baseRevId> <targetRevId>
  review request <project> <revisionId> --requester <name> [--reviewer <name>] [--comment <text>]
  review approve <reviewId> --actor <name> [--comment <text>]
  review reject <reviewId> --actor <name> [--comment <text>]
  review list <project>
  version
`);
}

export async function runCli(argv: string[]): Promise<number> {
  const { positional, flags } = parseFlags(argv);
  const asJson = flags.json === true;
  const cmd = positional[0];

  if (!cmd || cmd === "help" || flags.help === true) {
    printUsage();
    return 0;
  }

  if (cmd === "version" || flags.version === true) {
    const pkg = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, "..", "..", "package.json"),
        "utf-8",
      ),
    ) as { version: string };
    if (asJson) {
      process.stdout.write(
        `${JSON.stringify({ name: "deftlyforge", version: pkg.version })}\n`,
      );
    } else {
      process.stdout.write(`deftlyforge ${pkg.version}\n`);
    }
    return 0;
  }

  const config = loadConfig();
  const db = openForgeDatabase(config.dbPath);

  const output = (data: unknown, humanText: string) => {
    if (asJson) {
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    } else {
      process.stdout.write(`${humanText}\n`);
    }
  };

  try {
    if (cmd === "project") {
      const sub = positional[1];
      if (sub === "create") {
        const name = positional[2];
        if (!name) {
          process.stderr.write("Usage: deftlyforge project create <name>\n");
          return 2;
        }
        const project = createProject(db, config, {
          name,
          unit: (typeof flags.unit === "string" ? flags.unit : "mm") as ScultaUnit,
          defaultProfile:
            typeof flags.profile === "string" ? flags.profile : undefined,
        });
        output(project, `Created project "${project.name}" (${project.slug})`);
        return 0;
      }
      if (sub === "list") {
        const projects = listProjects(db);
        output(
          { projects },
          projects.length === 0
            ? "No projects found."
            : projects
                .map((p) => `${p.slug} (${p.id}) [${p.default_profile}, ${p.unit}]`)
                .join("\n"),
        );
        return 0;
      }
      if (sub === "register") {
        const projArg = positional[2];
        const filePath = positional[3];
        if (!projArg || !filePath) {
          process.stderr.write(
            "Usage: deftlyforge project register <project> <filePath>\n",
          );
          return 2;
        }
        const proj = getProject(db, projArg);
        if (!proj) throw new Error(`Project not found: ${projArg}`);
        const rec = registerCadFile(db, config, {
          projectId: proj.id,
          filePath,
        });
        output(rec, `Registered ${rec.rel_path} (sha256:${rec.sha256.slice(0, 12)}...)`);
        return 0;
      }
      process.stderr.write(`Unknown project subcommand: ${sub ?? ""}\n`);
      return 2;
    }

    if (cmd === "profile" && positional[1] === "list") {
      const profiles = listProfiles(db);
      output(
        { profiles },
        profiles
          .map((p) => `${p.name} (v${p.version}) — ${p.description}`)
          .join("\n"),
      );
      return 0;
    }

    if (cmd === "validate") {
      const projArg = positional[1];
      if (!projArg) {
        process.stderr.write("Usage: deftlyforge validate <project> [--profile <name>]\n");
        return 2;
      }
      const proj = getProject(db, projArg);
      if (!proj) throw new Error(`Project not found: ${projArg}`);
      const report = await runValidationJob(db, config, {
        projectId: proj.id,
        profileName: typeof flags.profile === "string" ? flags.profile : undefined,
        triggerSource: "cli",
      });
      output(report, formatJobReportMarkdown(report));
      return report.status === "failed" ? 1 : 0;
    }

    if (cmd === "provenance" && positional[1] === "verify") {
      const jobId = positional[2];
      if (!jobId) {
        process.stderr.write("Usage: deftlyforge provenance verify <jobId>\n");
        return 2;
      }
      const manifest = getProvenanceByJob(db, jobId);
      if (!manifest) throw new Error(`Provenance not found for job: ${jobId}`);
      const verification = verifyProvenanceManifest(manifest, config);
      output(
        verification,
        verification.valid
          ? `Provenance VERIFIED for job ${jobId}`
          : `Provenance INVALID for job ${jobId}: missing=${verification.missingFiles.length}, mismatches=${verification.hashMismatches.length}`,
      );
      return verification.valid ? 0 : 1;
    }

    if (cmd === "revision") {
      const sub = positional[1];
      if (sub === "create") {
        const projArg = positional[2];
        const label = positional[3];
        const jobId = typeof flags.job === "string" ? flags.job : undefined;
        if (!projArg || !label || !jobId) {
          process.stderr.write(
            "Usage: deftlyforge revision create <project> <label> --job <jobId>\n",
          );
          return 2;
        }
        const proj = getProject(db, projArg);
        if (!proj) throw new Error(`Project not found: ${projArg}`);
        const rev = registerRevision(db, {
          projectId: proj.id,
          label,
          jobId,
          parentRevisionId:
            typeof flags.parent === "string" ? flags.parent : null,
        });
        output(rev, `Created revision "${rev.label}" (${rev.id})`);
        return 0;
      }
      if (sub === "compare") {
        const baseId = positional[2];
        const targetId = positional[3];
        if (!baseId || !targetId) {
          process.stderr.write(
            "Usage: deftlyforge revision compare <baseRevId> <targetRevId>\n",
          );
          return 2;
        }
        const cmp = compareRevisions(db, baseId, targetId);
        output(cmp, `${cmp.summaryText}\n${cmp.equivalenceDisclaimer}`);
        return 0;
      }
      return 2;
    }

    if (cmd === "review") {
      const sub = positional[1];
      if (sub === "request") {
        const projArg = positional[2];
        const revId = positional[3];
        const requester =
          typeof flags.requester === "string" ? flags.requester : "operator";
        if (!projArg || !revId) return 2;
        const proj = getProject(db, projArg);
        if (!proj) throw new Error(`Project not found: ${projArg}`);
        const review = requestReview(db, {
          projectId: proj.id,
          revisionId: revId,
          requester,
          reviewer: typeof flags.reviewer === "string" ? flags.reviewer : undefined,
          comment: typeof flags.comment === "string" ? flags.comment : undefined,
        });
        output(review, `Review ${review.id} created (${review.status})`);
        return 0;
      }
      if (sub === "approve" || sub === "reject") {
        const reviewId = positional[2];
        const actor = typeof flags.actor === "string" ? flags.actor : "reviewer";
        const comment =
          typeof flags.comment === "string"
            ? flags.comment
            : `Marked ${sub} via CLI`;
        if (!reviewId) return 2;
        const updated = transitionReview(db, {
          reviewId,
          actor,
          toStatus: sub === "approve" ? "approved" : "rejected",
          comment,
        });
        output(updated, `Review ${updated.id} -> ${updated.status}`);
        return 0;
      }
      if (sub === "list") {
        const projArg = positional[2];
        if (!projArg) return 2;
        const proj = getProject(db, projArg);
        if (!proj) throw new Error(`Project not found: ${projArg}`);
        const reviews = listReviews(db, proj.id);
        output(
          { reviews },
          reviews
            .map((r) => `${r.id} [${r.status}] rev=${r.revision_id}`)
            .join("\n"),
        );
        return 0;
      }
      return 2;
    }

    process.stderr.write(`Unknown command: ${cmd}\n`);
    return 2;
  } catch (err) {
    process.stderr.write(
      `Error: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return 1;
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
