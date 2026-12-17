# Third-Party Notices & Attribution

**DeftlyForge** is developed and maintained by **Shivam Jaiswal** at **Deftly Solutions** (`https://github.com/exe-shivam/DeftlyForge`) and is licensed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)**.

## Upstream Project Attribution

DeftlyForge is a derivative work incorporating and orchestrating the **Sculta** 3D polyhedral modeling engine:

- **Project:** Sculta (`sculta` / `sculta-3d`)
- **Original Repository:** `https://github.com/wrong-nebula/sculta`
- **Upstream Commit:** `bdf8553` (post-`v0.4.7`)
- **Original Maintainer:** `wrong-nebula`
- **License:** `GPL-3.0-or-later` (see [`LICENSE`](LICENSE))

DeftlyForge preserves Sculta's core Rust/WASM geometry engine (`crates/sculta-*`, `wasm/sculta.wasm`, `lib/*`, `bin/sculta*.mjs`) without claiming original authorship of upstream Sculta code.

## Distinction of Contributions

- **Upstream Sculta Code:** `crates/*`, `lib/*`, `wasm/*`, `grammar/*`, `bin/sculta*.mjs`, `bench/*`, `examples/*`, `tests/npm_*.mjs`, `tests/boolean_nudge_policy.mjs`, `scripts/check_local_paths.py`.
- **New DeftlyForge Code:** `src/*`, `migrations/*`, `tests/forge/*`, `examples/deftlyforge/*`, and DeftlyForge documentation (`docs/UPSTREAM_AUDIT.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY_MODEL.md`, `docs/TEST_RESULTS.md`, `docs/DEPLOYMENT.md`, `docs/DEVELOPMENT.md`).
