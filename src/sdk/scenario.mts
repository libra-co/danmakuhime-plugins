// Desktop 0.5.2 can read projects and arrays. Keep an events-only export for
// earlier clients. Never move project settings or permissions onto events.
import type { Scenario, ReplayEvent, CompatibilityTarget } from "./index.js";
import { isRecord } from "./values.mjs";
import { inputs } from "./contract.mjs";
import { supportsPackage, compare } from "./versions.mjs";

// Count events the replay verifier actually tests. A list of expected hits
// is compared as a whole, whereas data, metrics and absent select individual keys.
export function countCheckedEvents(events: readonly ReplayEvent[]) {
  return events.filter(
    ({ expect }) =>
      expect &&
      (["applied", "reason", "enabled", "connected"].some((key) =>
        Object.hasOwn(expect, key),
      ) ||
        !!expect.absent?.length ||
        Object.keys(expect.data ?? {}).length > 0 ||
        Object.keys(expect.metrics ?? {}).length > 0),
  ).length;
}

export function asScenario(value: unknown): Scenario {
  const candidate = Array.isArray(value) ? { events: value } : value;
  validateScenario(candidate);
  return candidate;
}
function validateScenario(s: unknown): asserts s is Scenario {
  if (!isRecord(s) || !Array.isArray(s.events))
    throw Error("请提供事件数组或含 events 数组的完整项目。");
  if (!s.events.length) throw Error("演练没有事件，请至少添加 1 条。");
  if (s.events.length > 50)
    throw Error("当前有 " + s.events.length + " 条事件，每次最多 50 条。");
  if (new TextEncoder().encode(JSON.stringify(s)).length > 512 * 1024)
    throw Error("演练脚本不能超过 512 KiB");
  if (
    s.grants !== undefined &&
    (!Array.isArray(s.grants) || s.grants.some((v) => typeof v !== "string"))
  )
    throw Error("grants 应为权限名称数组");
  if (
    s.settings !== undefined &&
    (!s.settings || typeof s.settings !== "object" || Array.isArray(s.settings))
  )
    throw Error("settings 应为设置对象");
  if (s.setting !== undefined && typeof s.setting !== "string")
    throw Error("旧式模块的 setting 应为字符串");
  for (const [i, event] of s.events.entries()) {
    function bad(reason: string): never {
      throw Error("第 " + (i + 1) + " 条事件" + reason);
    }
    if (
      !event ||
      (!inputs.has(event.kind) &&
        !["scope", "access", "restart", "list"].includes(event.kind))
    )
      bad("类型无效");
    const label = (v: unknown) =>
      typeof v === "string" &&
      v.trim() &&
      [...v].length <= 72 &&
      !/\p{Cc}/u.test(v);
    if (event.expect !== undefined) {
      const c = event.expect;
      const map = isRecord;
      const dataKey = (v: unknown) =>
        typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v);
      if (
        !map(c) ||
        !Object.keys(c).length ||
        Object.keys(c).some(
          (k) =>
            ![
              "data",
              "absent",
              "connected",
              "enabled",
              "metrics",
              "applied",
              "reason",
            ].includes(k),
        )
      )
        bad("的 expect 需要有效的检查项");
      for (const k of ["data", "metrics"])
        if (
          c[k] !== undefined &&
          (!map(c[k]) || !Object.keys(c[k]).every(dataKey))
        )
          bad("的 expect." + k + " 需要键值对象");
      if (c.metrics && !Object.values(c.metrics).every(Number.isSafeInteger))
        bad("的 expect.metrics 需要整数");
      for (const k of ["absent", "applied"])
        if (
          c[k] !== undefined &&
          (!Array.isArray(c[k]) || !c[k].every(dataKey))
        )
          bad("的 expect." + k + " 需要代号数组");
      for (const k of ["connected", "enabled"])
        if (c[k] !== undefined && typeof c[k] !== "boolean")
          bad("的 expect." + k + " 需要布尔值");
      if (
        c.reason !== undefined &&
        ![
          "list",
          "scope",
          "access",
          "restart",
          "permission",
          "duplicate",
          "offline",
          "recovered",
          "source",
          "applied",
          "ignored",
        ].includes(String(c.reason))
      )
        bad("的 expect.reason 无效");
    }
    if (event.kind === "scope") {
      if (![event.account, event.room, event.session].every(label))
        bad("需要模拟账号 account、房间 room 和场次 session");
      if (event.seed !== undefined) {
        const seed = event.seed;
        if (
          !Number.isInteger(seed?.version) ||
          seed.version < 1 ||
          seed.version > 32 ||
          !seed.values ||
          typeof seed.values !== "object" ||
          Array.isArray(seed.values)
        )
          bad("的 seed 需要有效旧版本和 values 对象");
      }
    }
    if (event.kind === "access") {
      if (!event.grants && !event.sources)
        bad("请提供 grants 或 sources 模拟授权");
      for (const name of ["grants", "sources"]) {
        const items = event[name];
        if (
          items !== undefined &&
          (!Array.isArray(items) ||
            items.length > 50 ||
            items.some(
              (item) =>
                typeof item !== "string" ||
                !item.trim() ||
                new TextEncoder().encode(item).length > 256,
            ))
        )
          bad("的 " + name + " 需要代号数组");
      }
      if (
        event.sources &&
        (new Set(event.sources).size !== event.sources.length ||
          event.sources.some((v: string) => {
            const parts = /^(twitch|bilibili|youtube)\/(.+)$/u.exec(v);
            return !parts?.[2]?.trim() || /\p{Cc}/u.test(v);
          }))
      )
        bad("的 sources 需要不重复的 平台/来源 代号，例如 twitch/a");
    }
    if (
      event.kind === "list" &&
      (!label(event.panel) ||
        !Number.isInteger(event.block) ||
        event.block < 0 ||
        !["first", "up", "down", "remove", "undo"].includes(event.op) ||
        (event.op !== "undo" &&
          (!Number.isInteger(event.row) || event.row < 0)))
    )
      bad("列表操作需要 panel、block、op 和行号 row");
    if (
      ["source_chat", "source_support"].includes(event.kind) &&
      !["bilibili", "twitch", "youtube"].includes(event.platform)
    )
      bad("需要额外来源的 platform");
    if (
      event.details !== undefined &&
      (!["history", "devices", "receipt", "button"].includes(event.kind) ||
        !event.details ||
        typeof event.details !== "object" ||
        Array.isArray(event.details) ||
        new TextEncoder().encode(JSON.stringify(event.details)).length > 8192 ||
        (event.details.leaders !== undefined &&
          (!Array.isArray(event.details.leaders) ||
            event.details.leaders.length > 20)))
    )
      bad("演练详情无效");
    if (event.kind === "service_result" && !label(event.service))
      bad("的 service 需要 1 至 72 字的模拟代号，不能含控制字符");
    if (
      event.after !== undefined &&
      (!Number.isInteger(event.after) || event.after < 0 || event.after > 86400)
    )
      bad("的 after 需要 0 至 86400 的整秒");
    for (const key of [
      "event_id",
      "content",
      "viewer",
      "input",
      "source",
      "service",
      "role",
      "platform",
    ])
      if (event[key] !== undefined && typeof event[key] !== "string")
        bad("的 " + key + " 应为字符串");
    if (
      event.kind === "button" &&
      event.input !== undefined &&
      (!event.input.trim() ||
        [...event.input].length > 256 ||
        /\p{Cc}/u.test(event.input))
    )
      bad("的 input 需要 1 至 256 个字符，不能只有空白或含控制字符");
    if (
      event.role !== undefined &&
      !["owner", "moderator", "viewer"].includes(event.role)
    )
      bad("的 role 应为 owner、moderator 或 viewer");
    if (event.recovered !== undefined && typeof event.recovered !== "boolean")
      bad("的 recovered 应为布尔值");
    for (const key of ["cents", "count"])
      if (
        event[key] !== undefined &&
        (!Number.isSafeInteger(event[key]) || event[key] < 0)
      )
        bad("的 " + key + " 应为非负整数");
  }
}

const fields = new Set([
  "expect",
  "kind",
  "panel",
  "block",
  "op",
  "row",
  "grants",
  "sources",
  "account",
  "room",
  "session",
  "seed",
  "after",
  "event_id",
  "content",
  "viewer",
  "input",
  "source",
  "service",
  "role",
  "platform",
  "recovered",
  "cents",
  "count",
  "details",
]);

export function desktopProject(input: unknown): Scenario {
  const s = asScenario(input);
  desktopEvents(s);
  return {
    events: s.events,
    ...(s.settings !== undefined && { settings: s.settings }),
    ...(s.setting !== undefined && { setting: s.setting }),
    ...(s.grants !== undefined && { grants: s.grants }),
    ...(s.trace !== undefined && { trace: s.trace }),
  };
}

export function desktopEvents(value: unknown) {
  const s = asScenario(value);
  for (const [i, event] of s.events.entries()) {
    if (Object.keys(event).some((k) => !fields.has(k)))
      throw Error("第 " + (i + 1) + " 条含演练接口以外的字段，请移除后再导出");
  }
  return {
    events: s.events,
    hasOptions: Object.keys(s).some((k) => k !== "events"),
  };
}

// Check package requirements as well as the file format and all included events.
export function minimumDesktop(
  pkg: CompatibilityTarget | null,
  scenario: unknown,
  project = true,
) {
  const { events } = asScenario(scenario);
  const floor = events.some(
    (e) =>
      e.details != null || ["devices", "history", "receipt"].includes(e.kind),
  )
    ? "0.5.4"
    : events.some((e) => ["like", "share", "pk"].includes(e.kind))
      ? "0.5.3"
      : project ||
          events.some(
            (e) =>
              e.expect !== undefined ||
              ["scope", "access", "restart", "list"].includes(e.kind),
          )
        ? "0.5.2"
        : "0.5.1";
  return (
    ["0.5.1", "0.5.2", "0.5.3", "0.5.4"].find(
      (v) => compare(v, floor) >= 0 && (!pkg || supportsPackage(pkg, v)),
    ) ?? null
  );
}
