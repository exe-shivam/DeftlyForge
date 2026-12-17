# DeftlyForge Architecture

> "An AI-assisted engineering workspace for CAD validation, manufacturing readiness, reproducible model builds and reviewable engineering artifacts."

DeftlyForge is built by **Deftly Solutions** (Maintainer: **Shivam Jaiswal**) as a modular engineering orchestration workspace around the verified **Sculta** pure-Rust/WASM geometry kernel (`wrong-nebula/sculta`, `GPL-3.0-or-later`).

---

## Architectural Principle

**Preserve Sculta as the geometry engine.** DeftlyForge does not fork or rewrite `sculta-core` or `sculta-lang` geometry primitives, booleans, or STEP/GLB/3MF exporters. Instead, DeftlyForge adds an independent TypeScript/Bun orchestration layer around Sculta's verified `wasm/sculta.wasm` (`lib/index.mjs`) and CLI (`bin/sculta.mjs`) boundary.

```text
+-------------------------------------------------------------------+
|               DeftlyForge Interfaces                              |
|  CLI (`deftlyforge`)  |  MCP (`deftlyforge-mcp`)  |  Web UI/HTTP   |
+-------------------------------------------------------------------+
            |                       |                      |
+-------------------------------------------------------------------+
|               DeftlyForge Domain Modules (`src/`)                 |
|  workspace | validation | provenance | revisions | reviews        |
+-------------------------------------------------------------------+
            |                       |                      |
+------------------------+  +-------------------+  +----------------+
| Security & Isolation   |  | SQLite Storage    |  | Sculta Engine  |
| (`src/security/`)      |  | (`src/storage/`)  |  | (`src/engine/`)|
| - Root confinement     |  | - Migrations      |  | - sculta.wasm  |
| - Symlink guard        |  | - Projects/Jobs   |  | - Strict eval  |
| - Size & CPU timeouts  |  | - Provenance/Diff |  | - Inspect/Lint |
| - Audit log            |  | - Review history  |  | - PNG/SVG/STEP |
+------------------------+  +-------------------+  +----------------+
```

---

## Module Ownership & Interfaces

1. **Configuration & Logging (`src/config/`, `src/logging/`):**
   - Validates environment variables (`DEFTLYFORGE_WORKSPACE_DIR`, `DEFTLYFORGE_MAX_INPUT_BYTES`, `DEFTLYFORGE_JOB_TIMEOUT_MS`, `DEFTLYFORGE_BIND`, `DEFTLYFORGE_AUTH_TOKEN`).
   - Emits structured JSON logs with secret redaction.
2. **Storage (`src/storage/`):**
   - Lightweight, migration-backed SQLite (`bun:sqlite`) with versioned SQL files in `migrations/`.
   - Stores projects, registered CAD files, validation profiles, jobs, diagnostics, artifacts, provenance manifests, revisions, immutable review events, and security audit logs.
3. **Security (`src/security/`):**
   - Canonicalizes paths (`realpath`), blocks `..` traversal, symlink escapes, and dangling symlinks, enforces extension allowlists (`.sculta`, `.glb`, `.obj`, `.stl`), caps input bytes and job execution duration, and records audit events.
4. **Geometry Engine Adapter (`src/engine/`):**
   - Wraps `lib/index.mjs` + `wasm/sculta.wasm` to evaluate `Sculta-Pipe` scripts and inspect meshes (`--strict` watertightness, bounding box, vertex/face counts, volume, surface area, Euler genus, lint warnings, studio PNGs, SVG blueprints, and `.glb`/`.step`/`.stl`/`.3mf` exports).
5. **Project Workspace (`src/workspace/`):**
   - Manages CAD projects, registers source files with SHA-256 digests, and maintains workspace validation defaults.
6. **Validation Pipeline (`src/validation/`):**
   - Applies reusable quality profiles (`strict-manifold`, `fdm-readiness-draft`, `cnc-inspection-envelope`, `lightweight-mesh`), executes batch jobs, evaluates configurable warning/failure thresholds, and generates JSON + Markdown engineering reports.
7. **Artifact Provenance (`src/provenance/`):**
   - Produces verifiable `manifest.json` records capturing input SHA-256 hashes, Sculta engine version + WASM SHA-256 digest, profile snapshot, output artifact SHA-256 hashes, and ISO-8601 build timestamps.
8. **Revision Comparison (`src/revisions/`):**
   - Registers model revisions and compares geometry metadata, validation status, diagnostic deltas, and changed artifacts—explicitly noting that metadata equality does not prove full geometric equivalence.
9. **Engineering Review Workflow (`src/reviews/`):**
   - Tracks review requests (`draft -> pending_review -> approved | rejected`), reviewer role checks, and an append-only `df_review_events` table.
10. **CLI, MCP & Web UI (`src/cli/`, `src/mcp/`, `src/server/`, `src/ui/`):**
    - Provides `deftlyforge` CLI (with `--json`), workspace-confined `deftlyforge-mcp`, and a responsive Light/Dark engineering workspace UI backed by real SQLite and Sculta data.
