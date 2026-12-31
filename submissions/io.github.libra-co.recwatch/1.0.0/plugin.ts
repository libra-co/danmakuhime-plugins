// SPDX-License-Identifier: MIT
// Rebuild the source manifest using only the public SDK and synthetic events.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  definePlugin,
  defineScenario,
  type Rule,
  type Scenario,
} from "@danmakuhime/sdk";

const read = new URL("./replay.json", import.meta.url);
export const scenario: Scenario = defineScenario(
  JSON.parse(readFileSync(read, "utf8")),
);

// These ids are the only device transitions that selector.c may propose.
const states = {
  unknown: "无法确认 · 请检查 OBS 连接",
  idle: "未推流 · 不检查漏录",
  safe: "正在推流 · 正在录制",
  missing: "推流未录制 · 请开始录制",
  paused: "录制已暂停 · 请恢复录制",
} as const;

const transitions: Rule[] = Object.entries(states).map(([id, value]) => ({
  id,
  on: "devices",
  write: { key: "health", op: "set", value },
}));
const marker = {
  id: "mark",
  on: "button",
  label: "标记当前时刻",
  effect: "marker",
  clip: { before: 60, after: 15 },
  text: "检查录制状态 · 核对附近片段",
  cooldown: 3,
} as const satisfies Rule;

export const plugin = definePlugin({
  id: "io.github.libra-co.recwatch",
  name: "漏录提醒",
  sdk: 1,
  version: "1.0.0",
  author: "DanmakuHime",
  description:
    "OBS 正在推流却没录制或暂停录制时，私下提醒一次。保留最近三段异常，手动标记排查时刻。需在本场允许读取设备状态。",
  requires: ">=0.5.4, <0.6.0",
  permissions: [
    "panels",
    "private_data",
    "devices",
    "notes",
    "controls",
    "timeline",
    "receipts",
  ],
  program: {
    fields: [
      {
        id: "alerts",
        kind: "toggle",
        label: "异常或失联时发私人提醒",
        default: true,
      },
    ],
    data: { version: 1, quota: 4096 },
    panels: [
      {
        id: "recording",
        title: "漏录提醒",
        columns: 2,
        accent: "#087F73",
        blocks: [
          {
            kind: "data",
            key: "health",
            label: "上次收到的 OBS 状态",
            span: 2,
          },
          { kind: "data", key: "seen", label: "检查时刻 · 北京时间" },
          { kind: "data", key: "count", label: "本场异常次数" },
          {
            kind: "button",
            rule: marker.id,
            label: marker.label,
            indicator: "status",
            display: "status",
            span: 2,
          },
          {
            kind: "list",
            key: "recent",
            label: "最近三段 · 按检测时刻估算",
            span: 2,
          },
          { kind: "text", label: "本场授权设备后，状态变化时更新。", span: 2 },
        ],
      },
    ],
    rules: [
      ...transitions,
      {
        id: "warn",
        on: "devices",
        effect: "note",
        text: "{data.seen} · {data.health}。请核对 OBS 实际状态。",
        notify: "$alerts",
      },
      {
        id: "lost",
        on: "devices",
        effect: "note",
        text: "{data.seen} · 无法继续读取 OBS，录制情况未知。请检查连接。",
        notify: "$alerts",
      },
      marker,
      {
        id: "associate",
        on: "receipt",
        receipt_for: marker.id,
        write: { key: "request", op: "remove" },
      },
      {
        id: "marked",
        on: "receipt",
        receipt_for: marker.id,
        write: { key: "status", op: "capture" },
      },
    ],
    places: {
      tasks: ["recording"],
      sidebar: ["recording"],
      shortcuts: [marker.id],
    },
    demo: scenario,
  },
});

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  console.log(JSON.stringify(plugin, null, 2));
}
