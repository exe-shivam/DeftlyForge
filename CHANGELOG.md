# Changelog

All notable changes to **DeftlyForge** (by **Deftly Solutions**, maintained by **Shivam Jaiswal**) are documented in this file.

## [0.4.8-dev] — DeftlyForge Initial Release (2026-12-17)

### Added (DeftlyForge — Deftly Solutions)
- **Forensic Audit & Architecture:** Added [`docs/UPSTREAM_AUDIT.md`](docs/UPSTREAM_AUDIT.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), and [`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md).
- **Legal & Security Policy:** Added [`NOTICE.md`](NOTICE.md) and [`SECURITY.md`](SECURITY.md) preserving `GPL-3.0-or-later` and `wrong-nebula/sculta` attribution.
- **SQLite Storage & Migrations:** Added `migrations/0001_initial.sql` and `src/storage/db.ts` (`bun:sqlite` WAL mode + schema migration tracker).
- **Security Hardening (`src/security/`):** Added workspace root confinement, symlink escape & dangling-symlink detection, extension allowlists, input size caps, execution timeouts, timing-safe Bearer auth, and `df_audit_logs`.
- **Sculta WASM Adapter (`src/engine/sculta.ts`):** Wraps `lib/index.mjs` + `wasm/sculta.wasm` with digest metadata and timeout enforcement.
- **CAD Project Workspace (`src/workspace/`):** Project creation, file registration, SHA-256 hashing, and project settings.
- **Validation Pipeline & Quality Profiles (`src/validation/`):** Built-in profiles (`strict-manifold`, `fdm-readiness-draft`, `cnc-inspection-envelope`, `lightweight-mesh`), custom profiles, batch validation, and JSON/Markdown engineering reports.
- **Artifact Provenance (`src/provenance/`):** Verifiable `manifest.json` records binding input hashes, Sculta WASM SHA-256, profile snapshot, and output artifact hashes.
- **Revision Comparison & Reviews (`src/revisions/`, `src/reviews/`):** Geometry metadata comparison, changed artifact detection, and immutable `df_review_events` approval workflow.
- **CLI, MCP & Workspace UI (`src/cli/`, `src/mcp/`, `src/server/`, `src/ui/`):** Added `deftlyforge` CLI (`--json`), workspace-confined `deftlyforge-mcp` (with `confirm_destructive` gate), and responsive Light/Dark Engineering Workspace UI.
- **Tests & Examples:** Added `tests/forge/*` (11 tests, 75 assertions), `examples/deftlyforge/*`, and CI `deftlyforge-tests` workflow.

### Upstream Base
- Derived from [`wrong-nebula/sculta`](https://github.com/wrong-nebula/sculta) at commit `bdf8553` (`v0.4.7` / `0.4.8-dev`, `GPL-3.0-or-later`).
