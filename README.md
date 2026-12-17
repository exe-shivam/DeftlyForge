# DeftlyForge

> **An AI-assisted engineering workspace for CAD validation, manufacturing readiness, reproducible model builds and reviewable engineering artifacts.**

Developed and maintained by **Shivam Jaiswal** at **Deftly Solutions** (`https://github.com/exe-shivam/DeftlyForge`), built atop the verified pure-Rust/WASM **Sculta** polyhedral modeling engine (`https://github.com/wrong-nebula/sculta`).

> **Note:** DeftlyForge is an independent derivative project by Deftly Solutions, not an official upstream Sculta product. Both upstream Sculta and DeftlyForge are licensed under **`GPL-3.0-or-later`** (see [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md)).

---

## How DeftlyForge Differs from Upstream Sculta

Upstream **Sculta** provides a fast pure-Rust/WASM CAD modeling kernel, `Sculta-Pipe` language, single-run CLI, stdio MCP server, and zero-GPU PNG/SVG/STEP/GLB exporters. **DeftlyForge preserves Sculta untouched as the geometry engine** and adds a persistent engineering workspace layer around it:

- **Inherited from Upstream Sculta (`crates/*`, `lib/*`, `wasm/sculta.wasm`, `bin/sculta*.mjs`):** Pure-Rust/WASM mesh kernel, `Sculta-Pipe` evaluator, strict manifold checks, `inspect`/`lint` diagnostics, studio PNG/SVG rendering, and GLB/STEP/3MF/STL/OBJ export.
- **New in DeftlyForge (`src/*`, `migrations/*`, `tests/forge/*`):**
  1. **Migration-Backed Project Workspace (`src/workspace/`, `src/storage/`):** SQLite-persisted CAD projects, file registration, SHA-256 input hashing, and workspace defaults.
  2. **Validation Pipeline & Quality Profiles (`src/validation/`):** Reusable profiles (`strict-manifold`, `fdm-readiness-draft`, `cnc-inspection-envelope`, `lightweight-mesh`), configurable warning/failure thresholds, batch runs, and JSON/Markdown reports.
  3. **Artifact Provenance (`src/provenance/`):** Verifiable `manifest.json` linking input SHA-256 hashes, Sculta WASM SHA-256 digest, profile snapshot, and output artifact hashes.
  4. **Revision Comparison (`src/revisions/`):** Geometry metadata deltas, validation status diffs, and changed artifact tracking (with explicit non-equivalence disclaimer).
  5. **Engineering Review Workflow (`src/reviews/`):** Immutable `df_review_events` audit trail, role checks, and `draft -> pending_review -> approved | rejected` transitions.
  6. **Workspace-Confined MCP & CLI (`src/mcp/`, `src/cli/`):** `deftlyforge` CLI (`--json`) and `deftlyforge-mcp` with `--root` confinement and explicit approval required for destructive actions.
  7. **Engineering Workspace UI & HTTP Server (`src/ui/`, `src/server/`):** Responsive Light/Dark UI backed by real SQLite + Sculta WASM validation results, with optional Bearer auth.
  8. **Security Hardening (`src/security/`, `docs/SECURITY_MODEL.md`):** Path traversal & symlink-escape prevention, extension allowlists, input size caps, execution timeouts, and structured audit logs.

---

## Installation

```bash
git clone https://github.com/exe-shivam/DeftlyForge.git
cd DeftlyForge
bun install --frozen-lockfile
```

## Quickstart: Validate a CAD Project

```bash
# 1. Create a project and register an example Sculta model
bun run src/cli/main.ts project create "Flange Assembly" --unit mm
bun run src/cli/main.ts project register flange-assembly examples/deftlyforge/flange.sculta

# 2. Run strict validation and generate PNG, SVG, GLB, STEP, manifest.json & report.md
bun run src/cli/main.ts validate flange-assembly --profile strict-manifold --json

# 3. Launch the Engineering Workspace UI on http://127.0.0.1:4310
bun run serve
```

## Running Tests

```bash
bun run test
```

See [`docs/TEST_RESULTS.md`](docs/TEST_RESULTS.md) for exact command results and toolchain notes, [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for deployment, and [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) for development and troubleshooting.

## License & Attribution

Licensed under **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)** — see [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md).
Upstream Sculta copyright and authorship belong to `wrong-nebula` and upstream contributors.
