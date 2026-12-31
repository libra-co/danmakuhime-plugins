// Node.js 20+. Inspection and packaging never instantiate a module.
// Executing a guest requires an explicit --allow-wasm.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from "node:crypto";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

import { writeTypeScriptProject } from "./project.mjs";
import { exampleProject, localStarters, studioStarters } from "./starter.mjs";
import {
  SDK_VERSION,
  SDK_MAJOR,
  toWire,
  assertArtifact,
  ManifestError,
} from "./version.mjs";
import { readSelector, sourceInput } from "./selector-file.mjs";
const [command, ...args] = process.argv.slice(2);
const help = [
  "DanmakuHime SDK " + SDK_VERSION,
  "node sdk/pack.mjs <命令> ...",
  "  init <blank|ideas|relay|clipdesk|watchdesk|loyalty|earpiece|stageclock|producer|avcheck|rundown|signals|votegrid|interpreter|copilot|backers> <ID> <作者> <目录> [--ts]",
  "  build <声明式清单> <新包.dhplugin> [作者私钥]",
  "  pack <清单> <模块.wasm> <新包.dhplugin> [作者私钥]",
  "  replay <清单或安装包> <演练.json> [--trace] [--allow-wasm]",
  "  watch <项目目录> [--once] [--allow-wasm]",
  "  flow <发起插件> <接收插件> <联动.json> [--allow-wasm]",
  "  migration <旧包> <新包> <旧数据演练.json> [--allow-wasm]",
  "  audit <包.dhplugin> <演练.json> [--allow-wasm] [--report 新报告.json | --verify 已有报告.json]",
  "  budget <安装包.dhplugin> <演练.json> --allow-wasm [--json]  (可选，需要 Cargo)",
  "  desktop-events <演练.json> [新数组.json]",
  "  keygen <新私钥.pem>",
  "  sign <未签名包> <作者私钥> <新包.dhplugin>",
  "  check <清单或安装包> [--host 0.5.4]",
  "  capabilities",
  "  doctor <文件> [--host 0.5.4] [--previous 旧版.dhplugin]",
  "  attach-demo <清单.json> <演练.json> <新清单.json>",
  "  replay <文件> --demo [--allow-wasm] [--trace]",
  "doctor 和 check 会静态检查项目 manifest.json 旁的 selector.wasm。含模块时请用 pack 打包。",
  "演练实际发布文件时请传入 .dhplugin。仅在信任来源时允许模块执行。",
].join("\n");
import type { KeyObject } from "node:crypto";
import type { DiagnoseOptions } from "./diagnose.mjs";
import type { Manifest, ReplayEvent } from "./index.js";
import { isRecord, messageOf, parseJson } from "./values.mjs";
import { asScenario, desktopEvents } from "./scenario.mjs";
import { supportsPackage } from "./versions.mjs";
import { simulate } from "./replay.mjs";
import { normalize } from "./contract.mjs";
function read(file: string): unknown {
  if (
    extname(file).toLowerCase() === ".dhplugin" &&
    statSync(file).size > 768 * 1024
  )
    throw Error("安装包实际文件超过 768 KiB");
  try {
    const input = parseJson(readFileSync(file, "utf8"));
    if (extname(file).toLowerCase() === ".dhplugin") assertArtifact(input);
    return input;
  } catch (e) {
    if (e instanceof SyntaxError) throw Error("请检查 JSON 格式 · " + file);
    throw e;
  }
}
function objectFile(file: string) {
  const v = read(file);
  assert(isRecord(v), "请使用 JSON 对象");
  return v;
}
function targets() {
  const c = objectFile(
    fileURLToPath(new URL("./capabilities.json", import.meta.url)),
  );
  assert(typeof c.host === "string" && isRecord(c.publicClient));
  const { version, checked } = c.publicClient;
  assert(typeof version === "string" && typeof checked === "string");
  return { host: c.host, publicClient: { version, checked } };
}
function inspectInput(file: string) {
  return sourceInput(file, read(file), { inspect: true });
}
function checkCompanion(file: string, p: Record<string, unknown>) {
  sourceInput(file, p);
  if (
    !p.wasm &&
    extname(file) === ".json" &&
    existsSync(join(dirname(file), "selector.wasm"))
  )
    console.error(
      "注意，旁边的 selector.wasm 没有参与此操作。请用 pack 生成含模块的安装包，再用 replay 安装包 演练.json --allow-wasm 测试。",
    );
}
function readTemplate(path: string): Manifest {
  const raw = objectFile(path);
  const p = normalize(raw);
  assert(
    raw.sdk === SDK_MAJOR && p.api === 3 && !p.wasm && !raw.publisher,
    "模板需使用 SDK v1",
  );
  const { api: _format, wasm: _module, publisher: _signature, ...template } = p;
  return { sdk: SDK_MAJOR, ...template };
}
async function main() {
  if ((command === "--version" || command === "-v") && args.length === 0) {
    console.log("DanmakuHime SDK " + SDK_VERSION);
    return;
  }
  if (command === "--help" || command === "help") {
    console.log(help);
    return;
  }
  if (
    command === "watch" ||
    command === "flow" ||
    command === "migration" ||
    command === "audit"
  ) {
    const { studioCommand } = await import("./studio.mjs");
    await studioCommand(command, args);
    return;
  }
  if (command === "capabilities" && args.length === 0) {
    console.log(
      readFileSync(
        new URL("./capabilities.json", import.meta.url),
        "utf8",
      ).trim(),
    );
    return;
  }
  if (command === "doctor" && args.length) {
    const [current, ...flags] = args;
    const { diagnose } = await import("./diagnose.mjs");
    const options: DiagnoseOptions = targets();
    let report;
    try {
      while (flags.length) {
        const [name, value] = flags.splice(0, 2);
        assert(value && ["--host", "--previous"].includes(name), help);
        if (name === "--host") options.host = value;
        else options.previous = inspectInput(value);
      }
      report = await diagnose(inspectInput(current), options);
    } catch (e) {
      report = {
        ok: false,
        sdkVersion: SDK_VERSION,
        host: options.host,
        code: e instanceof ManifestError ? "MANIFEST" : "FILE",
        message: messageOf(e),
      };
    }
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
    return;
  }
  if (command === "attach-demo" && args.length === 3) {
    const [manifest, fixture, out] = args;
    const p = objectFile(manifest);
    assert(
      toWire(p).api === 3 && isRecord(p.program) && !p.publisher && !p.wasm,
      "请从未打包的 SDK v1 清单开始",
    );
    const demo = asScenario(read(fixture));
    p.program.demo = demo;
    const pkg = normalize(sourceInput(manifest, p, { inspect: true }));
    if (!pkg.wasm) simulate(pkg, demo);
    writeFileSync(out, JSON.stringify(p, null, 2) + "\n", { flag: "wx" });
    console.log("已绑定演练。打包后请用 replay 包文件 --demo 核对结果。");
    return;
  }
  if (
    command === "init" &&
    (args.length === 4 || (args.length === 5 && args[4] === "--ts"))
  ) {
    const [sample, id, author, dir] = args;
    assert(
      [
        "blank",
        ...studioStarters,
        "ideas",
        "relay",
        "signals",
        "votegrid",
        "interpreter",
        "copilot",
        "backers",
        "avcheck",
        "rundown",
      ].includes(sample),
      "请选择文档中的一个模板",
    );
    assert(!id.startsWith("org.danmakuhime."), "请使用自己的插件编号");
    const source = fileURLToPath(
      new URL(
        localStarters.includes(sample) ? "./starter/" : "./recipes/",
        import.meta.url,
      ),
    );
    const blank = sample === "blank";
    const p: Manifest = {
      ...(blank
        ? {
            name: "我的插件",
            description: "点击按钮增加一次计数。",
            sdk: SDK_MAJOR,
            requires: ">=0.5.1, <0.6.0",
            permissions: ["controls", "storage", "widgets"],
            program: {
              widgets: [
                {
                  id: "total",
                  kind: "counter",
                  title: "本场次数",
                  period: "session",
                  unit: "count",
                },
              ],
              rules: [
                {
                  id: "add",
                  on: "button",
                  label: "记一次",
                  metric: "total",
                  add: "one",
                },
              ],
            },
          }
        : readTemplate(join(source, sample + ".json"))),
      id,
      author,
      version: "1.0.0",
    };
    normalize(p);
    const events =
      p.program?.demo ??
      exampleProject(
        sample,
        blank
          ? { events: [{ kind: "button", content: "add" }] }
          : asScenario(
              read(
                join(
                  source,
                  sample === "rundown" ? "rundown-replay.json" : "replay.json",
                ),
              ),
            ),
      );
    // A new author gets a working positive example as well as a denial.
    // Never mutate a bundled or signed file on disk.
    if (
      !events.events.some(
        (e) =>
          e.expect?.applied?.length === 0 || e.expect?.reason === "permission",
      )
    ) {
      const repeat = events.events.find(
        (e) =>
          ![
            "scope",
            "list",
            "access",
            "restart",
            "connect",
            "disconnect",
          ].includes(e.kind),
      );
      assert(repeat, "模板没有可验证的输入");
      const after = Math.max(...events.events.map((e) => e.after ?? 0)) + 1;
      const denied: ReplayEvent = {
        ...repeat,
        after,
        expect: { applied: [], reason: "permission", enabled: false },
      };
      delete denied.event_id;
      events.events.push({ kind: "access", after, grants: [] }, denied, {
        kind: "access",
        after: after + 1,
        grants: p.permissions,
        expect: { enabled: true },
      });
    }
    normalize(p);
    simulate(p, events);
    mkdirSync(dir);
    if (args[4] === "--ts") writeTypeScriptProject(dir, p);
    for (const [name, data] of [
      ["manifest.json", p],
      ["replay.json", events],
    ] as const) {
      writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + "\n", {
        flag: "wx",
      });
    }
    writeFileSync(
      join(dir, ".gitignore"),
      "*.pem\n*.key\n.env*\n*.p8\nnode_modules/\n.build/\n",
      {
        flag: "wx",
      },
    );
    console.log(
      "已创建",
      dir,
      args[4] === "--ts"
        ? "。编辑 plugin.ts，进入项目运行 npm install --ignore-scripts 和 npm run build。"
        : "。用 node sdk/pack.mjs watch 项目目录 自动检查改动。",
    );
    return;
  }
  if (command === "budget") {
    const [file, scenario, ...flags] = args;
    assert(
      file &&
        scenario &&
        flags.includes("--allow-wasm") &&
        flags.every((f) => ["--allow-wasm", "--json"].includes(f)),
      help,
    );
    const { budget } = await import("./budget.mjs");
    await budget(read(file), read(scenario), {
      allowWasm: flags.includes("--allow-wasm"),
      json: flags.includes("--json"),
    });
    return;
  }
  if (command === "desktop-events" && [1, 2].includes(args.length)) {
    const [fixture, target] = args;
    const { events, hasOptions } = desktopEvents(read(fixture));
    const body = JSON.stringify(events, null, 2) + "\n";
    if (hasOptions)
      console.error("只导出事件数组。请在弹幕姬中另行核对设置与模拟权限。");
    if (target) {
      assert.equal(extname(target), ".json", "请使用新的 .json 文件名");
      writeFileSync(target, body, { flag: "wx" });
      console.log(
        "已导出 " +
          events.length +
          " 条，复制文件内容到「本机演练 → 开发者 · 重放事件」。",
      );
    } else process.stdout.write(body);
    return;
  }
  if (command === "replay" && args.length >= 2) {
    const [path, fixture, ...flags] = args;
    assert(
      flags.every((f) => ["--allow-wasm", "--trace"].includes(f)),
      help,
    );
    const { replayPackage } = await import("./debug.mjs");
    const source = objectFile(path);
    checkCompanion(path, source);
    if (flags.includes("--allow-wasm") && !source.wasm)
      throw Error(
        "指定了 --allow-wasm 但文件中没有模块，请传入 pack 生成的 .dhplugin",
      );
    const events =
      fixture === "--demo" ? normalize(source).program?.demo : read(fixture);
    assert(events, "此包没有内置演练，请指定 replay.json");
    const result = await replayPackage(source, events, {
      allowWasm: flags.includes("--allow-wasm"),
      trace: flags.includes("--trace"),
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (command === "keygen" && args.length === 1) {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    writeFileSync(
      args[0],
      privateKey.export({ format: "pem", type: "pkcs8" }),
      { mode: 0o600, flag: "wx" },
    );
    console.log("发布者公钥", pub(publicKey));
    return;
  }
  let input, dest, key;
  if (command === "build" && (args.length === 2 || args.length === 3)) {
    input = objectFile(args[0]);
    checkCompanion(args[0], input);
    dest = args[1];
    key = args[2];
    assert(
      [2, 3].includes(Number(toWire(input).api)) &&
        !input.publisher &&
        !input.wasm,
      "请使用 SDK v1 源清单",
    );
  } else if (command === "pack" && (args.length === 3 || args.length === 4)) {
    const [manifest, wasm, out, pem] = args;
    input = objectFile(manifest);
    assert(!input.wasm && !input.publisher, "请使用未打包清单");
    input = { ...toWire(input), wasm: readSelector(wasm) };
    dest = out;
    key = pem;
  } else if (command === "sign" && args.length === 3) {
    input = objectFile(args[0]);
    checkCompanion(args[0], input);
    dest = args[1];
    key = args[2];
    assert(!input.publisher, "请从未签名的包开始");
  } else if (
    command === "check" &&
    (args.length === 1 || (args.length === 3 && args[1] === "--host"))
  ) {
    input = inspectInput(args[0]);
    assert(isRecord(input), "请使用 JSON 对象");
  } else {
    throw new Error(help);
  }
  const pkg = normalize(input);
  const host =
    command === "check" && args.length === 3 ? args[2] : targets().host;
  if (!supportsPackage(pkg, host))
    throw Error("目标弹幕姬版本 " + host + " 不满足 " + pkg.requires);
  if (pkg.program?.demo && !pkg.wasm) simulate(pkg, pkg.program.demo);
  const message = Buffer.from(
    "DanmakuHime Extension v" + pkg.api + "\n" + JSON.stringify(pkg),
  );
  if (key) {
    const secret = createPrivateKey(readFileSync(key));
    assert.equal(secret.asymmetricKeyType, "ed25519");
    input.publisher = {
      key: pub(createPublicKey(secret)),
      signature: sign(null, message, secret).toString("hex"),
    };
  }
  if (input.publisher !== undefined) {
    assert(isRecord(input.publisher), "签名字段不完整");
    const { key, signature } = input.publisher;
    assert(typeof key === "string" && typeof signature === "string");
    assert.deepEqual(Object.keys(input.publisher).sort(), ["key", "signature"]);
    assert(/^[a-f0-9]{64}$/.test(key) && /^[a-f0-9]{128}$/.test(signature));
    const publicKey = createPublicKey({
      key: {
        kty: "OKP",
        crv: "Ed25519",
        x: Buffer.from(key, "hex").toString("base64url"),
      },
      format: "jwk",
    });
    assert(
      verify(null, message, publicKey, Buffer.from(signature, "hex")),
      "签名不匹配",
    );
    pkg.publisher = { key, signature };
    console.log("发布者公钥", key);
  } else {
    console.log("未签名");
  }
  const data = JSON.stringify(pkg, null, 2);
  assert(Buffer.byteLength(data) <= 768 * 1024, "包超出限制");
  if (dest) {
    assert.equal(extname(dest), ".dhplugin");
    writeFileSync(dest, data, { flag: "wx" });
  }
  console.log(
    "SDK " + SDK_VERSION + " · 包格式 " + pkg.api + " · SHA-256",
    createHash("sha256").update(JSON.stringify(pkg)).digest("hex"),
  );
}
function pub(key: KeyObject) {
  const { x } = key.export({ format: "jwk" });
  assert(x, "缺少发布者公钥");
  return Buffer.from(x, "base64url").toString("hex");
}
try {
  await main();
} catch (e) {
  console.error(messageOf(e));
  process.exitCode = 1;
}
