// Runs in a short-lived worker started only by an explicit developer action.
// No module imports, host commands, network, files or secrets enter the guest.
import { inspectWasm } from "./wasm.mjs";
import { simulate } from "./replay.mjs";

function bindGuest(p, measurements, generation = 0) {
  const binary = Uint8Array.from(atob(p.wasm), (c) => c.charCodeAt(0));
  const instance = new WebAssembly.Instance(inspectWasm(binary, true));
  const { input, memory, on_event } = instance.exports;
  const offset = input() >>> 0,
    capacity = p.api === 3 ? 49152 : 8192;
  if (offset + capacity > memory.buffer.byteLength)
    throw Error("input() 返回的区域不足 " + capacity + " 字节");
  const encode = new TextEncoder(),
    decode = new TextDecoder("utf-8", { fatal: true });
  return (frame, index, kind = 0, cents = 0) => {
    const body = JSON.stringify(frame);
    const bytes = encode.encode(body);
    if (bytes.length > capacity) throw Error("事件超出输入区大小");
    new Uint8Array(memory.buffer, offset, bytes.length).set(bytes);
    const out = BigInt.asUintN(64, on_event(kind, bytes.length, cents));
    // Only the optional CLI comparison needs the exact guest input/output.
    if (!out) {
      measurements?.push({
        index,
        kind,
        cents,
        body,
        expected: null,
        generation,
      });
      return undefined;
    }
    const start = Number(out >> 32n),
      length = Number(out & 0xffffffffn);
    if (
      !length ||
      length > (p.api === 3 ? 16384 : 2048) ||
      start + length > memory.buffer.byteLength
    )
      throw Error("返回值中的输出地址或长度无效");
    try {
      const expected = decode.decode(
        new Uint8Array(memory.buffer, start, length),
      );
      measurements?.push({ index, kind, cents, body, expected, generation });
      return JSON.parse(expected);
    } catch {
      throw Error("模块返回的内容不是有效 UTF-8 JSON");
    }
  };
}
function legacy(p, scenario, call, trace) {
  const kinds = ["chat", "superchat", "gift", "guard"];
  const effects = [],
    steps = [],
    seen = new Set();
  const setting = scenario.setting ?? "";
  if (typeof setting !== "string" || [...setting].length > 120)
    throw Error("v1 的 setting 最多 120 字");
  const grants = scenario.grants ?? p.permissions;
  if (!Array.isArray(grants) || !grants.every((k) => p.permissions.includes(k)))
    throw Error("未声明的演练权限");
  for (const [i, v] of scenario.events.entries()) {
    const kind = kinds.indexOf(v.kind) + 1;
    const step = { index: i + 1, kind: v.kind, applied: [], skipped: [] };
    steps.push(step);
    const id = v.event_id ?? i;
    const skip = seen.has(id)
      ? "duplicate"
      : v.recovered
        ? "recovered"
        : !kind
          ? "subscription"
          : !grants.includes(kind === 1 ? "chat" : "support")
            ? "permission"
            : null;
    seen.add(id);
    if (skip) {
      step.skipped.push({ reason: skip });
      continue;
    }
    const cents =
      kind === 1
        ? 0
        : Math.max(0, Math.min(1000000000, Math.trunc(v.cents ?? 0)));
    const content =
      kind === 4 ? "" : [...String(v.content ?? "")].slice(0, 512).join("");
    const answer = call(
      {
        kind,
        cents,
        content,
        ...(grants.includes("names") ? { name: "演练观众" } : {}),
        setting,
      },
      i + 1,
      kind,
      cents,
    );
    if (answer === undefined) {
      step.skipped.push({ reason: "selector" });
      continue;
    }
    if (
      !answer ||
      Array.isArray(answer) ||
      typeof answer !== "object" ||
      Object.keys(answer).some((k) => !["note", "highlight"].includes(k))
    )
      throw Error("v1 仅支持 note 和 highlight");
    for (const [effect, text] of Object.entries(answer)) {
      if (text == null || text === "") continue;
      if (
        typeof text !== "string" ||
        [...text].length > 160 ||
        /\p{Cc}/u.test(text)
      )
        throw Error("v1 输出过长或含控制字符");
      if (!grants.includes(effect === "note" ? "notes" : "highlight")) {
        step.skipped.push({ reason: "permission" });
        continue;
      }
      effects.push({ effect, text, rule: "v1" });
      step.applied.push(effect);
    }
  }
  return { cards: [], effects, ...(trace ? { trace: steps } : {}) };
}
function run({ pkg, scenario, trace, measure, delivery }) {
  try {
    const measurements = measure ? [] : undefined;
    let generation = 0;
    let call = bindGuest(pkg, measurements);
    const reset = () => {
      call = bindGuest(pkg, measurements, ++generation);
    };
    const result =
      pkg.api === 1
        ? legacy(pkg, scenario, call, trace)
        : simulate(pkg, scenario, {
            select: (...args) => call(...args),
            reset,
            trace,
            delivery,
          });
    if (measurements) result.measurements = measurements;
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e.message || "模块执行失败" };
  }
}
if (
  typeof self !== "undefined" &&
  typeof self.postMessage === "function" &&
  typeof document === "undefined"
) {
  self.onmessage = ({ data }) => self.postMessage(run(data));
} else if (typeof process !== "undefined" && process.versions?.node) {
  const { parentPort, workerData } = await import("node:worker_threads");
  parentPort?.postMessage(run(workerData));
}
