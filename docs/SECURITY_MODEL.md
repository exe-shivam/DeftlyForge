# DeftlyForge Threat Model & Security Architecture

- **Product:** DeftlyForge (by Deftly Solutions)
- **Last Updated:** 2026-12-17

---

## 1. Threat Model & Trust Boundaries

DeftlyForge processes user-supplied CAD scripts (`.sculta`), 3D meshes (`.glb`, `.obj`, `.stl`), MCP tool arguments, and HTTP API requests.

| Threat Vector | Impact | Mitigation in DeftlyForge |
|---|---|---|
| **Path Traversal (`../`)** | Arbitrary file read/write outside workspace | `resolveSafeWorkspacePath()` normalizes and verifies `path.relative(rootReal, targetReal)` never starts with `..` or is absolute. |
| **Symlink Escapes & Dangling Symlinks** | Reading/overwriting host files via symlinked project files | `lstatSync` + `realpathSync` checks on every path component; symlinks resolving outside `workspaceRoot` and dangling symlinks are rejected. |
| **Untrusted / Malformed CAD Files** | Parser crashes, NaN geometry, memory/CPU exhaustion | Evaluated inside Sculta's WASM sandbox (`wasm/sculta.wasm`), `--strict` watertightness enabled by default, input byte caps (`DEFTLYFORGE_MAX_INPUT_BYTES`, default 10 MB), and per-job timeout (`DEFTLYFORGE_JOB_TIMEOUT_MS`, default 30s). |
| **Arbitrary File Imports / Extension Spoofing** | Executing or indexing non-CAD files | Explicit file extension allowlist (`.sculta`, `.glb`, `.obj`, `.stl`) for CAD registration and explicit export allowlist (`.glb`, `.step`, `.3mf`, `.stl`, `.obj`, `.png`, `.svg`, `.json`, `.md`). |
| **Untrusted MCP Arguments** | Agent escaping workspace or deleting project state | `deftlyforge-mcp` confines all paths to `--root` (`workspaceRoot`), validates JSON schemas strictly, and requires explicit `confirm_destructive: true` approval for destructive operations. |
| **Unauthenticated HTTP Access** | Unauthorized job triggers or data exfiltration | Server binds `127.0.0.1` by default; all mutating (`POST`) endpoints enforce timing-safe Bearer token auth (`DEFTLYFORGE_AUTH_TOKEN`) when configured, and reject `Content-Length` exceeding `DEFTLYFORGE_MAX_INPUT_BYTES` with `413 Payload Too Large`. Note: `GET` workspace/artifact reads remain open for the local single-operator UI; place behind an authenticated reverse proxy if exposing beyond localhost. |
| **Secret Exposure in Logs/Reports** | Credential leakage in provenance or console logs | Structured logger redacts `token`, `secret`, `password`, `authorization`, and `apiKey` fields; provenance manifests record only file hashes and non-secret profile configs. |
| **Unsafe Archive / Output Directory Pollution** | Overwriting source files or system paths | All job outputs are isolated under `<workspace>/.deftlyforge/artifacts/<jobId>/` with sanitized filenames (`^[a-zA-Z0-9._-]+$`). |
| **Dependency Vulnerabilities** | Supply-chain compromise | Zero external runtime npm dependencies for core orchestration (`bun:sqlite` + `node:*` + Sculta WASM); upstream Rust dependencies tracked in `Cargo.lock` (14 crates). |

---

## 2. Audit Logging

All security-relevant actions (project creation, file registration, blocked path/symlink attempts, validation job execution, review approvals/rejections, and destructive operations) are recorded in `df_audit_logs` with actor, action, resource type, resource ID, outcome status, and timestamp.
