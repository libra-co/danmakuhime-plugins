/** DanmakuHime SDK 1.0 · public authoring contract. */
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
  normalize(manifest);
  return manifest;
}

/** Convert a checked, unsigned source to its desktop representation. */
export function compilePlugin(manifest: Manifest): PluginPackage {
  return normalize(manifest);
}

export function defineScenario<const S extends Scenario>(scenario: S): S {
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
