import { normalize } from "./contract.mjs";
import { asScenario } from "./scenario.mjs";
import { isRecord } from "./values.mjs";
import { SDK_MAJOR } from "./version.mjs";

// Keep author input as data, never splice user strings into executable code.
function literal(data: unknown) {
  return JSON.stringify(data, null, 2).replace(
    /^(\s*)"__proto__":/gm,
    '$1["__proto__"]:',
  );
}

export function typeScriptExample(input: unknown, events: unknown) {
  if (!isRecord(input) || input.sdk !== SDK_MAJOR)
    throw Error("导出 TypeScript 前请把历史清单迁移到 SDK v1。");
  normalize(input);
  const scenario = asScenario(events);
  return [
    'import { definePlugin, defineScenario, replayPackage } from "@danmakuhime/sdk";',
    "",
    "export const plugin = definePlugin(" + literal(input) + ");",
    "",
    "export const scenario = defineScenario(" + literal(scenario) + ");",
    "",
    "export function rehearse() {",
    "  return replayPackage(plugin, scenario, { trace: true });",
    "}",
    "",
  ].join("\n");
}
