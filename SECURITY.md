# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| `0.4.x` (DeftlyForge `main`) | Yes |

## Reporting a Vulnerability

If you discover a security vulnerability in **DeftlyForge** (such as path traversal, symlink escape, WASM sandbox bypass, SSRF/auth bypass, or arbitrary file access), please do **not** open a public issue with exploit details.

Instead, report it privately via GitHub Security Advisories on `https://github.com/exe-shivam/DeftlyForge/security/advisories/new` or contact **Shivam Jaiswal (Deftly Solutions)**.

Please include:
- Affected component (`src/security/`, `src/mcp/`, `src/server/`, or upstream `sculta` core).
- Minimal reproduction steps or test case.
- Impact assessment.

## Security Guarantees

See [`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md) for workspace confinement, input size limits, execution timeouts, and audit logging details.
