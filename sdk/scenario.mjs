// The desktop rehearsal field accepts only an array. A project file can also
// specify settings and simulated grants. Never put those in desktop events.
import { inputs } from "./contract.mjs";

export function asScenario(value) {
  const s = Array.isArray(value) ? { events: value } : value;
  if (!Array.isArray(s?.events) || !s.events.length || s.events.length > 50)
    throw Error("请提供 1 至 50 条事件，可用事件数组或含 events 的对象");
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
    throw Error("v1 的 setting 应为字符串");
  for (const [i, event] of s.events.entries()) {
    const bad = (reason) => {
      throw Error("第 " + (i + 1) + " 条事件" + reason);
    };
    if (!event || !inputs.has(event.kind)) bad("类型无效");
    if (
      ["source_chat", "source_support"].includes(event.kind) &&
      !["bilibili", "twitch", "youtube"].includes(event.platform)
    )
      bad("需要额外来源的 platform");
    if (
      event.kind === "service_result" &&
      (typeof event.service !== "string" || !event.service.trim())
    )
      bad("需要服务编号 service");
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
  return s;
}

const fields = new Set([
  "kind",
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
]);

export function desktopEvents(value) {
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
