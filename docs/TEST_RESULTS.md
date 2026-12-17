# DeftlyForge Test & Verification Results

- **Date:** 2026-12-17
- **Environment:** macOS (Apple Silicon), Bun `1.4.5`, Node.js `v26.13.1`, Python `3.15.2`

## Summary Table

| Check | Exact Command | Exit Code | Status | Details |
|---|---|---:|---|---|
| TypeScript Typecheck | `bun run typecheck` (`bunx tsc --noEmit`) | `0` | **PASS** | 0 errors across `src/**/*.ts` and `tests/forge/**/*.ts`. |
| DeftlyForge Unit, Security & Integration Suite | `bun run test:forge` (`bun test tests/forge`) | `0` | **PASS** | **11 pass, 0 fail, 75 expect() calls** across 5 files (`config_logging`, `security`, `workspace_validation`, `revisions_reviews`, `mcp_cli_server`). |
| Upstream Sculta WASM, CLI, MCP & Docs Suite | `bun run test:sculta` (`node tests/boolean_nudge_policy.mjs && node tests/npm_smoke.mjs && node tests/npm_docs_examples.mjs`) | `0` | **PASS** | Verified boolean rollback, ESM/Edge APIs, `bin/sculta.mjs`, 5/5 `SKILL.md` recipes, `bin/sculta-mcp.mjs`, and 6/6 `--root` symlink confinement tests. |
| Local Path Guard | `python3 scripts/check_local_paths.py` | `0` | **PASS** | 0 hardcoded `/Users/...` or `/home/...` paths across tracked files. |
| Rust Workspace Tests | `cargo test --locked --release ...` | — | **BLOCKED** | `rustc` / `cargo` toolchain not installed in local environment. Configured in `.github/workflows/ci.yml`. |
| Rust Clippy Lints | `cargo clippy --locked --workspace --all-targets --all-features -- -D warnings` | — | **BLOCKED** | `cargo` not installed locally. Configured in `.github/workflows/ci.yml`. |
| WASM Rebuild from Source | `npm run build:wasm` | — | **BLOCKED** | Requires `cargo` + `wasm32-unknown-unknown` target; prebuilt `wasm/sculta.wasm` verified via `bun run test:sculta`. |
| OpenCASCADE STEP B-Rep Check | `uv run ... python bench/verify_occt_step.py --suite` | — | **NOT RUN** (local) / **PASS** (CI) | Requires native `sculta` release binary locally; passed in GitHub Actions `occt-step-verify`. |
| Live E2E Server, Batch Profiles, 7 MCP Tools, Concurrency & Format Matrix | `bun run verify_phase2.ts` (ephemeral workspace) | `0` | **PASS** | Verified live HTTP server, `401` auth gate, 4 built-in profiles, batch validation, `.step`/`.stl`/`.3mf`/`.glb` byte headers, STL/GLB re-import (`328` verts, watertight), 16 parallel HTTP/SQLite ops, and all 7 MCP tools over stdio JSON-RPC. |
