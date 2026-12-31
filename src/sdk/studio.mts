// Local author tools. Never load a project's code or invoke its build scripts.
// Executing a guest always requires an explicit flag, including in watch mode.
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync, watch } from "node:fs";
import { join, resolve } from "node:path";
import { replayPackage } from "./debug.mjs";
import { diagnose } from "./diagnose.mjs";
import { asScenario, countCheckedEvents } from "./scenario.mjs";
import { migrate } from "./lab.mjs";
import { rehearseFlow } from "./flow.mjs";
import { normalize } from "./contract.mjs";
import { messageOf, parseJson, isRecord } from "./values.mjs";
import { SDK_VERSION, toWire, assertArtifact } from "./version.mjs";
import { sourceInput } from "./selector-file.mjs";

const meta = parseJson(
  readFileSync(new URL("./capabilities.json", import.meta.url), "utf8"),
);
assert(
  isRecord(meta) &&
    typeof meta.host === "string" &&
    meta.sdkVersion === SDK_VERSION,
  "能力索引与 SDK 版本不匹配，请重新下载完整工具箱",
);
const host = meta.host;
type StudioOptions = {
  once?: boolean;
  allowWasm?: boolean;
  report?: string;
  verify?: string;
};
interface AuditReport {
  format: 1;
  sdkVersion: string;
  host: string;
  sdkSha256: string;
  id: string;
  version: string;
  digest: string;
  artifactSha256: string;
  fixtureSha256: string;
  signed: boolean;
  guest: boolean;
  events: number;
  checks: number;
  materials: "passed";
  behavior: "manual" | "verified" | "no_assertions";
  ruleCount?: number;
  missed?: string[];
  effectCount?: number;
  resultSha256?: string;
}
const hash = (bytes: string | Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const show = (value: unknown) => console.log(JSON.stringify(value, null, 2));
function bytes(path: string, limit = 768 * 1024) {
  const stat = lstatSync(path);
  assert(stat.isFile() && stat.size <= limit, "仅支持符合大小限制的普通文件");
  const b = readFileSync(path);
  assert(b.length === stat.size, "文件正在变化，请重试");
  return b;
}
function parse(b: Buffer) {
  try {
    return parseJson(new TextDecoder("utf-8", { fatal: true }).decode(b));
  } catch {
    throw Error("请检查文件编码和 JSON 格式");
  }
}
const load = (path: string) => parse(bytes(path));
const staticCheck = async (file: unknown, previous?: unknown) => {
  const info = await diagnose(file, { host, previous });
  assert(info.ok, info.code + " · " + info.message);
  return info;
};
function runtimeFingerprint() {
  return hash(
    [
      "capabilities.json",
      "contract.mjs",
      "values.mjs",
      "version.mjs",
      "versions.mjs",
      "scenario.mjs",
      "catalog.mjs",
      "lab.mjs",
      "wasm.mjs",
      "worker.mjs",
      "debug.mjs",
      "replay.mjs",
      "diagnose.mjs",
      "selector-file.mjs",
      "studio.mjs",
    ]
      .map((name) => hash(readFileSync(new URL("./" + name, import.meta.url))))
      .join("/"),
  );
}
export async function auditArtifact(
  path: string,
  fixture: string,
  { allowWasm = false } = {},
) {
  assert(path.endsWith(".dhplugin"), "请使用将要交付的 .dhplugin 原件");
  const a = bytes(path),
    b = bytes(fixture, 512 * 1024);
  const file = parse(a),
    scenario = asScenario(parse(b));
  assertArtifact(file);
  const info = await staticCheck(file);
  const { program } = normalize(file);
  if (program?.demo)
    assert.deepEqual(
      program.demo,
      scenario,
      "随包演练与送审脚本不一致，请重建或使用对应脚本",
    );
  const checks = countCheckedEvents(scenario.events);
  const report: AuditReport = {
    format: 1,
    host,
    sdkVersion: SDK_VERSION,
    sdkSha256: runtimeFingerprint(),
    id: info.id,
    version: info.version,
    digest: info.digest,
    artifactSha256: hash(a),
    fixtureSha256: hash(b),
    signed: info.signed,
    guest: info.guest,
    events: scenario.events.length,
    checks,
    materials: "passed",
    behavior: "manual",
  };
  if (!info.guest || allowWasm) {
    const result = await replayPackage(file, scenario, {
      trace: true,
      allowWasm,
    });
    const hit = new Set(result.trace.flatMap((v) => v.applied ?? []));
    const rules = program?.rules ?? [];
    const missed = rules.filter((r) => !hit.has(r.id)).map((r) => r.id);
    Object.assign(report, {
      behavior: checks ? "verified" : "no_assertions",
      ruleCount: rules.length,
      missed,
      effectCount: result.effects.length,
      resultSha256: hash(JSON.stringify(result)),
    });
  }
  return report;
}
export async function inspectProject(root: string, { allowWasm = false } = {}) {
  const path = join(root, "manifest.json");
  const file = toWire(load(path));
  assert(
    (file.api === 2 || file.api === 3) && !file.publisher && !file.wasm,
    "请使用未打包的 SDK v1 清单",
  );
  const fixture = asScenario(load(join(root, "replay.json")));
  const built = normalize(sourceInput(path, file, { inspect: true }));
  assert(built.program, "缺少规则");
  const info = await staticCheck(built);
  const result = await replayPackage(built, fixture, {
    trace: true,
    allowWasm,
  });
  const hit = new Set(result.trace.flatMap((e) => e.applied));
  const missed = built.program.rules
    .filter((r) => !hit.has(r.id))
    .map((r) => r.id);
  return {
    ok: true,
    sdkVersion: SDK_VERSION,
    id: info.id,
    version: info.version,
    digest: info.digest,
    demoChanged:
      !!built.program.demo && !isDeepStrictEqual(built.program.demo, fixture),
    events: result.trace.length,
    checks: countCheckedEvents(fixture.events),
    missed,
    rules: result.trace.map((e) => ({
      step: e.index,
      applied: e.applied,
      reason: e.reason,
    })),
    actions: result.effects.map(({ rule, effect }) => ({ rule, effect })),
  };
}
async function watchProject(path: string, options: StudioOptions) {
  const root = resolve(path);
  assert(lstatSync(root).isDirectory(), "请选择项目目录");
  if (options.once) {
    show(await inspectProject(root, options));
    return;
  }
  let busy = false,
    dirty = false,
    timer: ReturnType<typeof setTimeout> | undefined;
  const update = async () => {
    if (busy) {
      dirty = true;
      return;
    }
    busy = true;
    do {
      dirty = false;
      try {
        show(await inspectProject(root, options));
      } catch (error) {
        console.error(JSON.stringify({ ok: false, message: messageOf(error) }));
      }
    } while (dirty);
    busy = false;
  };
  const names = ["manifest.json", "selector.wasm", "replay.json"];
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(update, 150);
  };
  const sample = () =>
    names
      .map((name) => {
        try {
          const s = lstatSync(join(root, name), { bigint: true });
          return [s.ino, s.size, s.mtimeNs, s.ctimeNs].join("/");
        } catch {
          return "-";
        }
      })
      .join("|");
  let last = sample(),
    fallback = false;
  const polling = () => {
    if (fallback) return;
    fallback = true;
    console.error("系统监听不可用，改为每秒检查三个项目文件。");
    setInterval(() => {
      const current = sample();
      if (last !== current) {
        last = current;
        schedule();
      }
    }, 1000);
  };
  try {
    const watched = watch(root, (_event, name) => {
      if (!name || names.includes(String(name))) schedule();
    });
    watched.on("error", () => {
      watched.close();
      polling();
    });
  } catch {
    polling();
  }
  console.error(
    "正在监听 manifest.json、selector.wasm 和 replay.json。按 Ctrl+C 退出。",
  );
  await update();
}
export async function simulateMigration(
  previous: unknown,
  next: unknown,
  scenario: unknown,
  allowWasm = false,
) {
  const report = await staticCheck(next, previous);
  assert(report.upgrade, "缺少旧版清单");
  const project = asScenario(scenario);
  const seed = project.events[0];
  assert(
    seed.kind === "scope" &&
      seed.seed &&
      seed.seed.version === report.upgrade.schema[0],
    "首条 scope.seed 需提供与旧版匹配的模拟数据",
  );
  const { program } = normalize(next);
  assert(program?.data, "新版没有可迁移的私有数据");
  // Only key names leave the rehearsal. Never open the desktop database.
  const before = Object.keys(seed.seed.values).sort();
  const after = Object.keys(migrate(program.data, seed.seed)).sort();
  const result = await replayPackage(next, project, { trace: true, allowWasm });
  return {
    scope: "simulation",
    upgrade: report.upgrade,
    before,
    after,
    removed: before.filter((k) => !after.includes(k)),
    added: after.filter((k) => !before.includes(k)),
    steps: result.trace.length,
    checks: countCheckedEvents(project.events),
  };
}
export async function studioCommand(
  command: "watch" | "audit" | "flow" | "migration",
  args: string[],
) {
  const n = { watch: 1, audit: 2, migration: 3, flow: 3 }[command];
  const paths = args.slice(0, n),
    flags = args.slice(n);
  assert(
    paths.length === n && paths.every((p) => p && !p.startsWith("--")),
    "参数不完整，运行 pack.mjs help 查看说明",
  );
  const options: StudioOptions = {};
  while (flags.length) {
    const flag = flags.shift();
    assert(flag);
    if (flag === "--allow-wasm") options.allowWasm = true;
    else if (command === "watch" && flag === "--once") options.once = true;
    else if (command === "audit" && ["--report", "--verify"].includes(flag)) {
      assert(
        flags[0] &&
          !flags[0].startsWith("--") &&
          !options.report &&
          !options.verify,
        "请选择一份报告",
      );
      options[flag === "--report" ? "report" : "verify"] = flags.shift();
    } else throw Error("无法识别选项 " + flag);
  }
  if (command === "watch") return watchProject(paths[0], options);
  const standalone = (path: string) => sourceInput(path, load(path));
  if (command === "flow")
    return show(
      await rehearseFlow(paths.slice(0, 2).map(standalone), load(paths[2]), {
        ...options,
        replay: replayPackage,
      }),
    );
  if (command === "migration")
    return show(
      await simulateMigration(
        standalone(paths[0]),
        standalone(paths[1]),
        load(paths[2]),
        options.allowWasm,
      ),
    );
  const report = await auditArtifact(paths[0], paths[1], options);
  if (options.verify) {
    assert(
      report.behavior === "verified",
      "请先运行含断言的演练。模块执行需要 --allow-wasm",
    );
    assert.deepEqual(
      load(options.verify),
      report,
      "包、脚本、SDK 或回放结果已经变化，请重新核验",
    );
  }
  if (options.report)
    writeFileSync(options.report, JSON.stringify(report, null, 2) + "\n", {
      mode: 0o600,
      flag: "wx",
    });
  show(report);
}
