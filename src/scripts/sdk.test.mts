/** Consumer tests run outside the published package. No registry access. */
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { typeScriptExample } from "../sdk/source.mjs";
import { templates as webTemplates } from "../web/ui.js";
import {
  SDK_MAJOR,
  SDK_VERSION,
  compilePlugin,
  replayPackage,
} from "../sdk/index.js";
import { fingerprint } from "../sdk/catalog.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const tsc = join(root, "../node_modules/typescript/bin/tsc");
const cli = join(root, "sdk/pack.mjs");
const templates: string[] = JSON.parse(
  readFileSync(join(root, "sdk/capabilities.json"), "utf8"),
).examples;
const node = (cwd: string, ...args: string[]) =>
  execFileSync(process.execPath, args, { cwd, encoding: "utf8" });

test("authoring guides use the SDK major and build before handing off to Mac", () => {
  // The blank starter is CLI-only. Each other advertised project is editable online.
  assert.deepEqual(
    [...templates].sort(),
    ["blank", ...Object.keys(webTemplates)].sort(),
  );
  for (const file of [
    "API.md",
    "DEBUGGING.md",
    "TYPESCRIPT.md",
    "starter/README.md",
    "STUDIO.md",
    "WORKFLOWS.md",
  ]) {
    const doc = readFileSync(join(root, "sdk", file), "utf8");
    for (const match of doc.matchAll(/\b(sdk|api)["']?\s*:\s*(\d+)\b/g)) {
      assert.equal(match[1], "sdk", `${file}: ${match[0]} is a desktop field`);
      assert.equal(Number(match[2]), SDK_MAJOR, file);
    }
    assert(
      !/dhplugin["']?\s+--build\b/i.test(doc),
      `${file}: build SDK sources with pack.mjs`,
    );
  }
});

test("all starters typecheck as consumer projects and a failed edit keeps the last manifest", async (t) => {
  const cwd = mkdtempSync(join(root, "starter-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const native = process.env.DH_NATIVE_CLI;
  if (native)
    assert(isAbsolute(native), "DH_NATIVE_CLI must be an absolute path");
  const files: string[] = [];
  for (const name of templates) {
    node(cwd, cli, "init", name, "dev.example." + name, "Author", name, "--ts");
    const manifest = JSON.parse(
      readFileSync(join(cwd, name, "manifest.json"), "utf8"),
    );
    assert.equal(manifest.sdk, SDK_MAJOR);
    assert(!Object.hasOwn(manifest, "api"));
    node(cwd, cli, "build", name + "/manifest.json", name + ".dhplugin");
    const pkg = JSON.parse(readFileSync(join(cwd, name + ".dhplugin"), "utf8"));
    assert.deepEqual(
      pkg,
      JSON.parse(JSON.stringify(compilePlugin(manifest))),
      name,
    );
    assert(!Object.hasOwn(pkg, "sdk"), name);
    // Only exercise SDK-generated declarative starters, never guest modules.
    if (native) {
      await t.test("Mac CLI checks and replays " + name, async () => {
        assert.equal(pkg.wasm, "");
        const mac = (...args: string[]) =>
          execFileSync(native, args, { cwd, encoding: "utf8", timeout: 15000 });
        const artifact = name + ".dhplugin";
        const events = name + "/replay.json";
        const hash = await fingerprint(pkg);
        assert(mac("--check", artifact).includes(hash));
        const expected = await replayPackage(
          pkg,
          JSON.parse(readFileSync(join(cwd, events), "utf8")),
        );
        const actual = JSON.parse(mac("--simulate", artifact, events));
        assert.deepEqual(actual, JSON.parse(JSON.stringify(expected)));
      });
    }
    assert.equal(
      node(cwd, cli, "check", name + "/manifest.json").includes(
        "SDK " + SDK_VERSION,
      ),
      true,
    );
    files.push(name + "/plugin.ts", name + "/build.ts");
  }
  node(
    cwd,
    tsc,
    "--ignoreConfig",
    "--module",
    "NodeNext",
    "--target",
    "ES2022",
    "--types",
    "node",
    "--strict",
    "--noEmit",
    ...files,
  );
  const dir = join(cwd, "blank");
  const original = readFileSync(join(dir, "manifest.json"));
  node(dir, tsc);
  node(dir, ".build/build.js");
  assert.deepEqual(readFileSync(join(dir, "manifest.json")), original);
  const renamed = join(dir, "renamed.dhplugin");
  writeFileSync(renamed, original);
  for (const args of [
    ["doctor", renamed],
    ["check", renamed],
    ["audit", renamed, join(dir, "replay.json")],
  ]) {
    const bad = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.equal(bad.status, 1);
    assert.match(bad.stdout + bad.stderr, /已打包/);
    if (args[0] === "doctor")
      assert.equal(JSON.parse(bad.stdout).code, "MANIFEST");
  }
  const file = join(dir, "plugin.ts");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace('"sdk": 1', '"sdk": 2'),
  );
  const fail = spawnSync(process.execPath, [tsc], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.notEqual(fail.status, 0);
  assert.match(fail.stdout, /TS2322/);
  assert.deepEqual(readFileSync(join(dir, "manifest.json")), original);
});

test("install the standalone SDK offline and compile and replay a real consumer", async (t) => {
  const cwd = mkdtempSync(join(root, "consumer-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({ name: "fixture", private: true, type: "module" }),
  );
  execFileSync(
    "npm",
    [
      "install",
      "--offline",
      "--cache",
      join(cwd, ".npm"),
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      join(root, "pages/danmakuhime-sdk-v1.tgz"),
    ],
    { cwd },
  );
  const exports: string[] = [];
  const reference = new Map<string, string>();
  for (const name of templates) {
    const folder = join(cwd, name);
    node(cwd, cli, "init", name, "dev.example." + name, "Studio", folder);
    const load = (file: string) =>
      JSON.parse(readFileSync(join(folder, file), "utf8"));
    writeFileSync(
      join(cwd, name + ".ts"),
      typeScriptExample(load("manifest.json"), load("replay.json")),
    );
    const run = await replayPackage(
      load("manifest.json"),
      load("replay.json"),
      { trace: true },
    );
    reference.set(name + ".ts", JSON.stringify(run));
    exports.push(name + ".ts");
  }
  const example = readFileSync(join(root, "sdk/examples/marker.ts"), "utf8");
  const src =
    example.replace('"../index.js"', '"@danmakuhime/sdk"') +
    [
      'import {SDK_VERSION} from "@danmakuhime/sdk";',
      'const id:"mark" = plugin.program.rules[0].id;',
      "const run=await rehearse();",
      "console.log(SDK_VERSION,id,run.effects[0].effect);",
    ].join("\n");
  writeFileSync(join(cwd, "main.ts"), src);
  const guide = readFileSync(join(root, "sdk/TYPESCRIPT.md"), "utf8");
  const match = /```ts\n([\s\S]+?)\n```/.exec(guide);
  assert(match, "Missing TypeScript quickstart");
  writeFileSync(join(cwd, "trial.mts"), match[1]);
  const readme = readFileSync(join(root, "../README.md"), "utf8");
  const quick = /```ts\n([\s\S]+?)\n```/.exec(readme);
  assert(quick, "Missing README quickstart");
  writeFileSync(join(cwd, "readme.mts"), quick[1]);
  node(
    cwd,
    tsc,
    "--ignoreConfig",
    "--module",
    "NodeNext",
    "--target",
    "ES2022",
    "--strict",
    "main.ts",
    "trial.mts",
    "readme.mts",
    ...exports,
  );
  assert.match(node(cwd, "readme.mjs"), /marker/);
  for (const file of exports) {
    const runner =
      'const {rehearse}=await import("./' +
      file.replace(/\.ts$/, ".js") +
      '"); console.log(JSON.stringify(await rehearse()))';
    assert.equal(
      node(cwd, "--input-type=module", "-e", runner).trim(),
      reference.get(file),
    );
  }
  assert.match(node(cwd, "trial.mjs"), /marker/);
  assert.equal(node(cwd, "main.js").trim(), SDK_VERSION + " mark marker");
});
