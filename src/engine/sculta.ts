import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { loadSculta } from "../../lib/index.mjs";
import type {
  ScultaExportFormat,
  ScultaFeaturesResult,
  ScultaInvariants,
  ScultaLintReport,
  ScultaUnit,
} from "../../lib/index.d.ts";
import { withTimeout } from "../security/index.ts";

export interface EngineMetadata {
  engineName: "sculta-wasm";
  engineVersion: string;
  wasmSha256: string;
}

export interface GeometryInspection {
  invariants: ScultaInvariants;
  lint: ScultaLintReport;
  features: ScultaFeaturesResult | null;
}

export interface EngineEvalResult {
  inspection: GeometryInspection;
  exports: Record<string, Uint8Array>;
}

const PACKAGE_ROOT = resolve(import.meta.dirname, "..", "..");

let cachedEngineMeta: EngineMetadata | null = null;

export function getEngineMetadata(): EngineMetadata {
  if (cachedEngineMeta) return cachedEngineMeta;
  const pkg = JSON.parse(
    readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf-8"),
  ) as { version?: string };
  const wasmBytes = readFileSync(resolve(PACKAGE_ROOT, "wasm/sculta.wasm"));
  const wasmSha256 = createHash("sha256").update(wasmBytes).digest("hex");
  cachedEngineMeta = {
    engineName: "sculta-wasm",
    engineVersion: pkg.version ?? "0.4.8-dev",
    wasmSha256,
  };
  return cachedEngineMeta;
}

export async function evaluateCadInput(params: {
  filePath: string;
  bytes: Uint8Array;
  unit?: ScultaUnit;
  strict?: boolean;
  timeoutMs?: number;
  exportFormats?: ScultaExportFormat[];
}): Promise<EngineEvalResult> {
  const {
    filePath,
    bytes,
    unit = "mm",
    strict = true,
    timeoutMs = 30_000,
    exportFormats = ["png", "svg", "glb"],
  } = params;

  const run = async (): Promise<EngineEvalResult> => {
    const engine = await loadSculta();
    const session = engine.createSession();
    try {
      session.setUnit(unit);
      const ext = extname(filePath).toLowerCase();
      if (ext === ".sculta") {
        const script = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        session.eval(script, { strict, unit });
      } else {
        const safeName = basename(filePath).replace(/[^a-zA-Z0-9._-]/g, "_");
        session.insertAsset(safeName, bytes);
        session.eval(`imported_part = load("${safeName}")`, { strict, unit });
      }

      const invariants = session.invariants();
      const lint = session.lint({ includeRawBox: false });
      let features: ScultaFeaturesResult | null = null;
      try {
        features = session.features();
      } catch {
        features = null;
      }

      const exports: Record<string, Uint8Array> = {};
      for (const fmt of exportFormats) {
        if (fmt === "png") {
          exports.png = session.exportViewPngBytes({
            scene: true,
            view: "quad",
            size: 512,
          });
        } else if (fmt === "svg") {
          const svg = session.exportSceneSvg();
          exports.svg = new TextEncoder().encode(svg);
        } else {
          exports[fmt] = session.exportSceneBytes(fmt);
        }
      }

      return {
        inspection: { invariants, lint, features },
        exports,
      };
    } finally {
      session.free();
    }
  };

  return withTimeout(run(), timeoutMs, `Sculta evaluation (${basename(filePath)})`);
}
