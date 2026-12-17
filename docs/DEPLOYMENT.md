# Deployment Guide — DeftlyForge

## Local / Workstation Deployment (Bun)

1. Install dependencies:
   ```bash
   bun install --frozen-lockfile
   ```
2. Configure environment variables (optional overrides):
   ```bash
   export DEFTLYFORGE_WORKSPACE_DIR=/path/to/cad-workspace
   export DEFTLYFORGE_BIND_HOST=127.0.0.1
   export DEFTLYFORGE_PORT=4310
   export DEFTLYFORGE_AUTH_TOKEN="$(openssl rand -hex 32)"
   export DEFTLYFORGE_MAX_INPUT_BYTES=10485760
   export DEFTLYFORGE_JOB_TIMEOUT_MS=30000
   ```
3. Start the Engineering Workspace UI & HTTP API:
   ```bash
   bun run serve
   ```
   Open `http://127.0.0.1:4310/`.

## Headless CI Validation Gate (GitHub Actions Example)

```yaml
- name: Validate CAD models with DeftlyForge
  run: |
    bun run src/cli/main.ts project create "CI Gate" --unit mm
    bun run src/cli/main.ts project register ci-gate examples/deftlyforge/flange.sculta
    bun run src/cli/main.ts validate ci-gate --profile strict-manifold --json
```

## Security Checklist Before Exposing HTTP

- Keep `DEFTLYFORGE_BIND_HOST=127.0.0.1` unless behind a TLS reverse proxy.
- Always set `DEFTLYFORGE_AUTH_TOKEN` when binding to a non-loopback interface.
- Keep `DEFTLYFORGE_WORKSPACE_DIR` pointed at a dedicated directory with no symlinks pointing outside.
