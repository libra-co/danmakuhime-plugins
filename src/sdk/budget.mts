// Optional cross-check using the public wasmi crate. Ordinary SDK operations
// (including replay) never build or invoke the Rust tool.
import { isRecord, parseJson } from "./values.mjs";
import { asScenario } from "./scenario.mjs";
interface MeterReport {
  startup: number;
  limit: number;
  calls: {
    cold: number;
    sequence: number;
    index: number;
    sameAfterRestart: boolean;
  }[];
}
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { replayPackage } from "./debug.mjs";

function checkReport(
  value: unknown,
  expected: number[],
): asserts value is MeterReport {
  const valid = (x: unknown) =>
    typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  if (
    !isRecord(value) ||
    !valid(value.startup) ||
    !valid(value.limit) ||
    !Array.isArray(value.calls) ||
    value.calls.length !== expected.length ||
    !value.calls.every(
      (row: unknown, index) =>
        isRecord(row) &&
        row.index === expected[index] &&
        valid(row.sequence) &&
        valid(row.cold) &&
        typeof row.sameAfterRestart === "boolean",
    )
  )
    throw Error("计量结果不完整或与模块调用顺序不匹配。");
}

export async function budget(
  pkg: unknown,
  scenario: unknown,
  { allowWasm = false, json = false } = {},
) {
  if (!isRecord(pkg) || typeof pkg.wasm !== "string" || !pkg.wasm)
    throw Error("仅含 WebAssembly 的安装包需要预算检查。");
  const { measurements } = await replayPackage(pkg, scenario, {
    allowWasm,
    measure: true,
  });
  if (!measurements?.length)
    throw Error("模拟事件没有调用模块，请核对订阅和授权，改用匹配的演练数据。");
  const wasm = Buffer.from(pkg.wasm, "base64");
  const length = Buffer.alloc(4);
  length.writeUInt32LE(wasm.length);
  const run = spawnSync("cargo", ["run", "--locked", "--quiet"], {
    cwd: fileURLToPath(new URL("./meter/", import.meta.url)),
    input: Buffer.concat([
      length,
      wasm,
      Buffer.from(JSON.stringify(measurements)),
    ]),
    stdio: ["pipe", "pipe", "inherit"],
    encoding: "utf8",
    timeout: 240_000,
  });
  if (run.error && "code" in run.error && run.error.code === "ENOENT")
    throw Error(
      "预算检查需要 Rust 和 Cargo，请安装后重试。普通 replay 不需要 Rust。",
    );
  if (run.error) throw run.error;
  if (run.status !== 0)
    throw Error("预算检查失败。请查看上方的编译或解释器提示。");
  const report = parseJson(run.stdout);
  checkReport(
    report,
    measurements.map((row) => row.index),
  );
  const { startup, limit, calls } = report;
  const all = asScenario(scenario).events;
  const max = Math.max(...calls.map((c) => Math.max(c.cold, c.sequence)));
  if (json) {
    console.log(
      JSON.stringify(
        { engine: "wasmi 2.0.6", ...report, events: all.length, max },
        null,
        2,
      ),
    );
    return;
  }
  console.log(
    "wasmi 2.0.6 · 模拟输入 " +
      all.length +
      " 条 · 模块调用 " +
      calls.length +
      " 次",
  );
  console.log(
    "初始化 " + startup + " · 事件最高 " + max + " · 单项上限 " + limit,
  );
  console.log("序号    新实例    连续执行    事件");
  for (const c of calls) {
    console.log(
      [
        String(c.index).padStart(4),
        String(c.cold).padStart(8),
        String(c.sequence).padStart(10),
        all[c.index - 1].kind,
        c.sameAfterRestart ? "" : "重建实例后结果有变化",
      ]
        .join("  ")
        .trimEnd(),
    );
  }
  console.log("仅覆盖这组模拟输入。正式环境的解释器版本、输入和开销可能不同。");
}
