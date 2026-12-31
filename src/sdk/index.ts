/** DanmakuHime SDK 1.0 · public authoring contract. */
import { ManifestError, toWire } from "./version.mjs";
import { isRecord } from "./values.mjs";
import { normalize } from "./contract.mjs";
export { SDK_VERSION, SDK_MAJOR } from "./version.mjs";
import type { Manifest, Scenario, PluginPackage } from "./types.js";
import { asScenario } from "./scenario.mjs";
export type * from "./types.js";

/**
 * Preserve rule and field literals for editor completion and test fixtures.
 * The same runtime checks apply to TypeScript, JSON and browser projects.
 */
export function definePlugin<const M extends Manifest>(manifest: M): M {
  compilePlugin(manifest);
  return manifest;
}

/** Assemble and statically validate a desktop package. This never runs a
 * selector. A supplied selector must be nonempty, even in JavaScript. */
export function compilePlugin(
  manifest: Manifest,
  options?: { selector: Uint8Array },
): PluginPackage {
  if (!isRecord(manifest) || !Object.hasOwn(manifest, "sdk"))
    throw new ManifestError(
      "请使用 sdk: 1 源清单。验证成品包请使用 diagnose。",
    );
  if (options === undefined) return normalize(manifest);
  const bytes = options?.selector;
  if (
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > 512 * 1024
  )
    throw new ManifestError(
      "selector 必须是非空且不超过 512 KiB 的 Uint8Array",
    );
  // Convert in small chunks so a full-size module cannot exhaust the stack.
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return normalize({ ...toWire(manifest), wasm: btoa(binary) });
}

export function defineScenario<const S extends Scenario>(scenario: S): S {
  if (Array.isArray(scenario))
    throw new ManifestError("请把模拟事件写在 events 数组里。");
  asScenario(scenario);
  return scenario;
}
export type { Diagnosis, DiagnoseOptions, UpgradeReport } from "./diagnose.mjs";
export { diagnose } from "./diagnose.mjs";
export { replayPackage } from "./debug.mjs";
export type {
  ReplayResult,
  TracedResult,
  TraceStep,
  PreviewEffect,
  DisplayBlock,
  DisplayPanel,
  DisplayCard,
  PlaybackOptions,
} from "./result.js";
