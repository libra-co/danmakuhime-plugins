/** Scaffold only. Building or executing a developer's project is always explicit. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Manifest } from "./types.js";
import { SDK_VERSION } from "./version.mjs";

export function writeTypeScriptProject(folder: string, manifest: Manifest) {
  const put = (name: string, value: string) =>
    writeFileSync(join(folder, name), value, { flag: "wx" });
  const json = (name: string, value: unknown) =>
    put(name, JSON.stringify(value, null, 2) + "\n");
  const types = readFileSync(new URL("./types.d.ts", import.meta.url), "utf8");
  put(
    "sdk-types.d.ts",
    "// DanmakuHime SDK " + SDK_VERSION + " · generated editor types\n" + types,
  );
  put(
    "plugin.ts",
    [
      "// Edit this file, then run npm run build to regenerate manifest.json.",
      'import type { Manifest } from "./sdk-types.js";',
      "",
      "const plugin = " +
        JSON.stringify(manifest, null, 2) +
        " satisfies Manifest;",
      "",
      "export default plugin;",
      "",
    ].join("\n"),
  );
  put(
    "build.ts",
    [
      'import { writeFileSync, renameSync } from "node:fs";',
      'import plugin from "./plugin.js";',
      "",
      'const output = new URL("../manifest.json", import.meta.url);',
      'const temp = new URL("./manifest.json", import.meta.url);',
      'writeFileSync(temp, JSON.stringify(plugin, null, 2) + "\\n");',
      "renameSync(temp, output);",
      "",
    ].join("\n"),
  );
  json("tsconfig.json", {
    compilerOptions: {
      target: "ES2022",
      module: "NodeNext",
      strict: true,
      types: ["node"],
      noEmitOnError: true,
      verbatimModuleSyntax: true,
      outDir: ".build",
      rootDir: ".",
    },
    include: ["plugin.ts", "build.ts", "sdk-types.d.ts"],
  });
  json("package.json", {
    name: manifest.id,
    version: manifest.version,
    private: true,
    type: "module",
    scripts: { check: "tsc --noEmit", build: "tsc && node .build/build.js" },
    devDependencies: { "@types/node": "24.19.2", typescript: "6.0.3" },
  });
}
