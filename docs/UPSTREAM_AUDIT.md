# Upstream Forensic Audit — `wrong-nebula/sculta`

- **Audit Date:** 2026-12-17
- **Upstream Repository:** `https://github.com/wrong-nebula/sculta`
- **Audited Commit:** `bdf8553` (`Document issues-only contributions and remove pull request instructions`, post-`v0.4.7`, marked `0.4.8-dev`)
- **Upstream Maintainer:** `wrong-nebula`
- **Upstream License:** `GPL-3.0-or-later` (`LICENSE`, `Cargo.toml`, `package.json`)

---

## 1. Original Architecture

Sculta is a pure-Rust polyhedral CAD/3D modeling engine with a minimal dependency footprint (14 external crates in `Cargo.lock`, zero runtime npm dependencies) and a prebuilt WebAssembly distribution (`sculta-3d`).

### Cargo Workspace Members (`Cargo.toml`)

| Crate | Role | In `default-members` |
|---|---|---|
| `crates/sculta-core` | Mesh kernel, BVH4 booleans, bevels, shell, Catmull-Clark subsurf, remesh, QEM decimate, LSCM UVs, spatial queries, zero-GPU studio PNG/SVG renderer, GLB/STEP/3MF/STL/OBJ I/O | Yes |
| `crates/sculta-lang` | `Sculta-Pipe` & compact DSL parser/evaluator, GBNF grammar, semantic selectors | Yes |
| `crates/sculta-cli` | Native CLI (`eval`, `lint`, `render`, `draw`, `spec`, `mcp`) | Yes |
| `crates/sculta-mcp` | Compact stdio JSON-RPC 2.0 MCP server (`eval`, `inspect`, `export`, `view`) with `--root` confinement | Yes |
| `crates/sculta-wasm` | `cdylib` WASM target powering `lib/index.mjs`, `bin/sculta.mjs`, `bin/sculta-mcp.mjs`, and edge/worker runtimes | No |
| `crates/sculta-server` | Opt-in multi-threaded HTTP/1.1 microservice (`/health`, `/spec`, `/v1/eval`, `/v1/process`) | No |
| `crates/sculta-print` | Opt-in 3D printing DFM audit, orientation, heatmaps, `.3mf`/`.step` export | No |
| `crates/sculta-cad` | Opt-in mechanical CAD, STEP/NURBS import/surfacing, CNC DFM, ISO 286 fits | No |

### Node.js / WASM Layer
- `wasm/sculta.wasm` (~0.8–0.99 MB) + `lib/index.mjs`, `lib/edge.mjs`, `lib/workerd.mjs`, `bin/sculta.mjs`, `bin/sculta-mcp.mjs`.
- Provides cross-platform execution of `eval`, `lint`, `render`, `draw`, `inspect`, and stdio MCP without requiring a local Rust compiler.

---

## 2. Existing Feature Inventory

1. **Declarative Modeling (`Sculta-Pipe`):** Primitives, booleans (`cut`, `join`, `intersect`), `bevel`, `shell`, `subsurf`, `remesh`, `decimate`, `pipe`, `loft`, `sweep`, `thread`, `text3d`, linear/radial patterns, semantic selectors.
2. **Strict Manifold Enforcement (`--strict`):** Rejects non-manifold, open-boundary, inverted-winding, `NaN`, or zero-volume results with transactional rollback.
3. **Deterministic Inspection & Lint:** `features(part)` (planes, bores/bosses, symmetry, `min`/`p01`/`med` wall thickness), `clearance(a, b)`, `section(part, z)`, Euler genus, `--critique` craftsmanship lint, and pairwise assembly contact graph (`INTERSECTING`, `CONTACT`, `NEAR_GAP`, `DISJOINT`).
4. **Zero-GPU Studio Visuals & Exports:** 4-view (`quad`) or single-view studio PNGs, 1200x900 SVG blueprints, and `.glb`/`.step`/`.3mf`/`.stl`/`.obj` export.
5. **Filesystem Confinement:** `crates/sculta-core/src/fs_roots.rs` and `bin/sculta-mcp.mjs` enforce `--root` path confinement, symlink resolution, and dangling-symlink checks.

---

## 3. Existing Limitations (Supported by Code Evidence)

1. **No Project Workspace or Persistent Registry:** `bin/sculta.mjs` and `crates/sculta-cli` operate statelessly on individual files/stdin; there is no project manifest, input file hash registry, or workspace configuration.
2. **No Reusable Validation Profiles or Batch Pipeline:** Quality checks (`--strict`, `--critique`, `inspect`) must be invoked ad hoc per run; there are no reusable manufacturing-quality profile definitions, configurable warning/failure thresholds, or batch job runners.
3. **No Artifact Provenance & Reproducibility Manifests:** Exported `.glb`/`.step`/`.stl`/`.3mf` files carry no external provenance manifest binding input SHA-256, engine version + WASM digest, profile snapshot, and output SHA-256.
4. **No Revision Comparison or Engineering Review Workflow:** Sculta tracks single-session staleness in `sculta-mcp`, not cross-revision geometry/validation diffs or immutable approval/rejection records.
5. **Missing Security Policy & Server Hardening:** No `SECURITY.md` exists in the repository root. `crates/sculta-server/src/main.rs` enforces `MAX_BODY_BYTES` (16 MB), `MAX_HEADER_LINE_BYTES` (16 KB), and `REQUEST_READ_DEADLINE` (15s), but lacks authentication/authorization, per-evaluation execution timeouts, and structured audit logging.
6. **No Engineering Workspace UI:** Upstream provides `docs/showcase.html` for static marketing/showcase, not a real-data workspace for inspecting jobs, diagnostics, artifacts, revisions, or reviews.

---

## 4. Build Requirements

- **Native Rust Workspace (optional if using prebuilt WASM):** Rust `>= 1.82` (`edition = "2021"`), `cargo`, `clippy`, `wasm32-unknown-unknown` target, optional `wasm-opt` (Binaryen).
- **WASM / Node.js Runtime:** Node.js `>= 18.0.0` (verified on `v26.13.1`) or Bun (`1.4.5` available locally).
- **CI Path Guard:** Python 3 (`scripts/check_local_paths.py`).

---

## 5. Test Commands & Baseline Audit Status

| Check | Command | Local Status (2026-12-17) | Notes |
|---|---|---|---|
| WASM + npm smoke + docs examples | `npm test` | **PASS** (exit 0) | Verified `tests/boolean_nudge_policy.mjs`, `tests/npm_smoke.mjs` (6/6 passes incl. `--root` symlink confinement), `tests/npm_docs_examples.mjs` (5/5 recipes). |
| Rust workspace tests | `cargo test --locked --release ...` | **BLOCKED** | `rustc` / `cargo` not installed in local environment. Retained in `.github/workflows/ci.yml`. |
| Clippy | `cargo clippy --locked --workspace ...` | **BLOCKED** | `cargo` not installed locally. |
| Local path guard | `python3 scripts/check_local_paths.py` | Available | Prevents hardcoded `/Users/...` or `/home/...` paths in tracked files. |

---

## 6. Security Boundaries

- **Untrusted CAD/Script Inputs:** Malformed `.sculta`, `.glb`, `.obj`, `.stl` inputs could trigger excessive CPU/memory usage or parser failures; WASM sandboxing isolates memory, and orchestration must enforce input size caps and execution timeouts.
- **Filesystem Escape:** Path traversal (`..`), symlink escapes, and dangling symlinks must be blocked by resolving `realpath` against an explicit workspace root allowlist.
- **MCP & UI Server Boundaries:** Destructive actions require explicit approval; HTTP APIs must restrict bind host (`127.0.0.1` by default), validate all inputs, and avoid exposing environment secrets.

---

## 7. License Obligations

- Upstream `Cargo.toml` and `package.json` declare **`GPL-3.0-or-later`** with full GPLv3 text in `LICENSE`.
- `Cargo.lock` contains 14 permissive crates (`itoa`, `memchr`, `proc-macro2`, `quote`, `serde*`, `smallvec`, `syn`, `thiserror*`, `unicode-ident`, `zmij`) — all GPL-3.0-compatible.
- `package.json` has zero runtime dependencies and one devDependency (`@anomaly/tear`).
- **Derivative Obligation:** DeftlyForge must remain licensed under **`GPL-3.0-or-later`**, preserve upstream `LICENSE` and attribution to `wrong-nebula` / Sculta, clearly mark modified/new files, and introduce zero proprietary-only restrictions.

---

## 8. Proposed Extension Points

Build **DeftlyForge** as a clean, modular orchestration layer around Sculta's verified `lib/index.mjs` + `wasm/sculta.wasm` + `bin/sculta.mjs` engine (with optional native `sculta` binary support):

1. `src/workspace/` — Project creation, CAD file registration, SHA-256 hashing, config & history.
2. `src/storage/` — Lightweight migration-backed SQLite store (`bun:sqlite` / `node:sqlite`) for projects, jobs, artifacts, revisions, reviews, and audit logs.
3. `src/validation/` — Reusable manufacturing-quality profiles, batch runner, Sculta `--strict` + `inspect` + `lint` integration, structured JSON & Markdown reports.
4. `src/provenance/` — Input/output SHA-256 manifests, engine/WASM version digests, timestamps, reproducibility records.
5. `src/revisions/` — Revision registration, geometry metadata & validation comparison, changed artifact detection.
6. `src/reviews/` — Immutable review requests, status transitions (`draft -> pending_review -> approved | rejected`), comments, permission checks.
7. `src/security/` — Path confinement, symlink guard, input size/timeout limits, archive safety, audit logging.
8. `src/mcp/` & `src/cli/` — DeftlyForge workspace CLI (`deftlyforge`) and workspace-confined MCP server (`deftlyforge-mcp`).
9. `src/ui/` & `src/server/` — Authenticated/local engineering workspace UI backed by real SQLite & Sculta validation data.

---

## 9. Risks of Modifying Core Geometry Behaviour

Modifying `crates/sculta-core` or `crates/sculta-lang` directly risks breaking Sculta's verified watertight manifold invariants, OpenCASCADE AP214 STEP B-Rep parity, and compact WASM binary budget (`~0.8 MB`). Therefore, **DeftlyForge preserves Sculta's core geometry engine untouched** and orchestrates it through its stable WASM/CLI interfaces.
