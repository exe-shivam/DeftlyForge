# Development & Troubleshooting Guide — DeftlyForge

## Prerequisites

- **Bun** `>= 1.3` (verified on `1.4.5`)
- **Node.js** `>= 18` (for upstream `test:sculta` smoke tests)
- **Python 3** (for `scripts/check_local_paths.py`)
- **Rust** `>= 1.82` (optional; only needed if modifying `crates/*` or rebuilding `wasm/sculta.wasm`)

## Common Commands

```bash
bun run typecheck       # Run tsc --noEmit
bun run test:forge      # Run DeftlyForge unit, security, and integration tests
bun run test:sculta     # Run upstream Sculta WASM, CLI, and MCP tests
bun run test            # Run typecheck + test:forge + test:sculta
bun run serve           # Start the web UI and HTTP API on 127.0.0.1:4310
```

## Troubleshooting

- **`PATH_ESCAPE` or `SYMLINK_ESCAPE` on valid project files:** Ensure the file path is inside `DEFTLYFORGE_WORKSPACE_DIR` and does not traverse through symlinks pointing outside the workspace root.
- **`EVALUATION_FAILED` on `.sculta` scripts:** Verify syntax using `node bin/sculta.mjs eval --strict <file.sculta>` or test in non-strict mode via a custom profile (`requireWatertight: false`).
- **Port 4310 already in use:** Set `DEFTLYFORGE_PORT=4311` before running `bun run serve`.
