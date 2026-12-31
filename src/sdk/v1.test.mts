import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  SDK_MAJOR,
  SDK_VERSION,
  compilePlugin,
  definePlugin,
  defineScenario,
  diagnose,
  replayPackage,
} from "./index.js";
import { previewCards } from "./display.mjs";
import { normalize } from "./contract.mjs";
import { fingerprint } from "./catalog.mjs";
import { minimumDesktop } from "./scenario.mjs";
import { supportsPackage } from "./versions.mjs";

const plugin = definePlugin({
  sdk: 1,
  id: "dev.example.cue",
  author: "Studio",
  version: "1.0.0",
  name: "场记",
  description: "每次点击为主播记录一个时间点。",
  requires: ">=0.5.4, <0.6.0",
  permissions: ["controls", "timeline"],
  program: {
    rules: [
      {
        id: "mark",
        on: "button",
        label: "记一下",
        effect: "marker",
        text: "场记",
      },
    ],
  },
});
const rehearsal = defineScenario({
  events: [{ kind: "button", content: "mark" }],
});
const json = (name: string) =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));

test("one SDK major across CLI, editor, offline metadata and release reports", async () => {
  assert.equal(SDK_MAJOR, 1);
  assert.equal(SDK_VERSION, "1.0.0");
  assert.equal(json("package.json").version, SDK_VERSION);
  assert.equal(json("capabilities.json").sdkVersion, SDK_VERSION);
  assert.equal(json("capabilities.json").sdk, SDK_MAJOR);
  assert.equal(
    json("capabilities.json").desktopFormat,
    compilePlugin(plugin).api,
  );
  assert.equal(json("manifest.schema.json").properties.sdk.const, SDK_MAJOR);
  for (const name of ["pack", "author"]) {
    const cli = fileURLToPath(new URL("./" + name + ".mjs", import.meta.url));
    assert.equal(
      execFileSync(process.execPath, [cli, "--version"], {
        encoding: "utf8",
      }).trim(),
      "DanmakuHime SDK " + SDK_VERSION,
    );
  }
  const report = await diagnose(plugin, { host: "0.5.4" });
  assert(report.ok);
  assert.equal(report.sdkVersion, SDK_VERSION);
});

test("authoring, public previews and desktop artifacts keep the same semantics", async () => {
  const { sdk, ...base } = structuredClone(plugin);
  const legacy = normalize({ ...base, api: 3 });
  const compiled = compilePlugin(plugin);
  assert.equal(sdk, 1);
  assert.equal("api" in plugin, false);
  assert.equal("sdk" in compiled, false);
  assert.deepEqual(compiled, legacy);
  // Plain JavaScript consumers must get the same boundary as typed callers.
  assert.throws(
    () => Reflect.apply(definePlugin, undefined, [compiled]),
    /源清单/,
  );
  assert.throws(
    () => Reflect.apply(compilePlugin, undefined, [compiled]),
    /源清单/,
  );
  assert.throws(
    () => Reflect.apply(defineScenario, undefined, [rehearsal.events]),
    /events/,
  );
  assert.equal(await fingerprint(compiled), await fingerprint(legacy));
  assert.equal(minimumDesktop(plugin, rehearsal), "0.5.4");
  assert.equal(supportsPackage(plugin, "0.5.3"), false);
  assert.equal(supportsPackage(plugin, "0.5.4"), true);
  const result = await replayPackage(plugin, rehearsal, { trace: true });
  assert.deepEqual(
    result,
    await replayPackage(compiled, rehearsal, { trace: true }),
  );
  assert.deepEqual(result.trace[0].applied, ["mark"]);
});

test("reject ambiguous or pre-signed sources before guest inspection", async () => {
  for (const wrong of [
    { sdk: 0 },
    { sdk: "1" },
    { sdk: 2 },
    { api: 1 },
    { api: 3 },
    { wasm: "" },
    { publisher: null },
  ]) {
    const data = { ...plugin, ...wrong };
    assert.throws(() => normalize(data), /SDK/);
    assert.equal((await diagnose(data, { host: "0.5.4" })).code, "MANIFEST");
  }
  for (const wrong of [null, [], false, {}])
    assert.equal((await diagnose(wrong, { host: "0.5.4" })).code, "MANIFEST");
});

test("private metrics stay useful alongside panels, without leaking into OBS", async () => {
  const ideas = normalize(json("starter/ideas.json"));
  assert(ideas.program?.demo);
  const { cards } = await replayPackage(ideas, ideas.program.demo);
  const metric = cards.find((c) => c.kind !== "panel");
  assert(metric);
  const view = [...cards, { ...metric, id: "solo", title: "private-only" }];
  const host = previewCards(view, ideas.program, false);
  assert.deepEqual(
    host.widgets.map((w) => w.id),
    ["solo"],
  );
  const live = previewCards(view, ideas.program, true);
  assert.equal(live.widgets.length, 0);
  assert(live.panels.length);
  assert(!JSON.stringify(live).includes("private-only"));
  assert(
    live.panels.every((p) =>
      p.projection.blocks.every(
        (b) => !["list", "input", "button", "data"].includes(b.kind),
      ),
    ),
  );
  assert.deepEqual(previewCards([metric], undefined, true), {
    widgets: [],
    panels: [],
  });
});
