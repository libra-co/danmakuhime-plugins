import type {
  VersionCheck,
  DisplayBlock,
  Panel,
  ListAction,
  ReplayEvent,
  Capability,
} from "../sdk/index.js";
import { hasKey } from "../sdk/values.mjs";

/** Required elements fail at the named selector, not at the next listener. */
export function $<T extends HTMLElement = HTMLElement>(
  selector: string,
  expected?: { new (): T },
): T {
  const el = document.querySelector<T>(selector);
  if (!el || (expected && !(el instanceof expected)))
    throw Error("页面缺少组件 " + selector);
  return el;
}
export const all = <T extends HTMLElement = HTMLElement>(s: string) =>
  Array.from(document.querySelectorAll<T>(s));
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  ...children: (Node | string | number | null | undefined)[]
) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const part of children)
    if (part != null) el.append(typeof part === "number" ? String(part) : part);
  return el;
}
export function button(
  label: string | Node,
  cls: string,
  fn: (e: MouseEvent) => void,
) {
  const b = node("button", cls, label);
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}
export function link(label: string | Node, url: string, cls = "") {
  const a = node("a", cls, label);
  a.href = url;
  if (a.origin !== location.origin) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  return a;
}
export function save(name: string, value: unknown) {
  const blob = new Blob(
    [typeof value === "string" ? value : JSON.stringify(value, null, 2)],
    { type: "application/octet-stream" },
  );
  const url = URL.createObjectURL(blob),
    a = link("", url);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function message(el: HTMLElement, info: string, error = false) {
  el.textContent = info;
  el.hidden = !info;
  el.classList.toggle("error", error);
}
export async function read(path: string) {
  const response = await fetch(path, {
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) throw Error("读取失败，HTTP " + response.status);
  return response;
}
export const json = async <T = unknown>(path: string): Promise<T> =>
  (await read(path)).json();
export function clientNote(info?: VersionCheck) {
  if (!info)
    return node("small", "sub", "未取得正式版记录，安装前请核对客户端版本。");
  return node(
    "div",
    "client-note" + (info.compatible ? "" : " incompatible"),
    "公开正式版 " +
      info.version +
      (info.compatible ? " 符合版本要求" : " 无法安装此插件，可先在线演练"),
    node("small", "sub", "核对日期 " + info.checked),
  );
}
export const repo = "https://github.com/libra-co/danmakuhime-plugins";
export const grant: Record<Capability, string> = {
  chat: "主房间弹幕",
  support: "礼物、SC 与大航海",
  names: "观众昵称",
  notes: "私有提醒",
  highlight: "提出上屏建议",
  identity: "匿名观众代号",
  roles: "房管和主播身份",
  presence: "进场与关注",
  lifecycle: "连接和开播状态",
  timer: "定时任务",
  controls: "手动控件",
  storage: "本机统计",
  widgets: "直播组件",
  tasks: "工作台待办",
  obs: "请求切换 OBS 场景",
  vts: "请求 VTS 表情",
  vts_hotkey: "请求 VTS 热键",
  speech: "请求朗读",
  reply: "请求发送弹幕",
  service: "请求提交服务",
  animation: "内置动效",
  source_chat: "已选额外频道弹幕",
  source_support: "已选频道支持消息",
  private_data: "本机私有数据",
  panels: "自定义面板",
  service_result: "接收服务返回文字",
  timeline: "逐次确认剪辑标记",
  replay: "经确认保存 OBS 回放",
  devices: "本场授权读取节目场景名和设备状态",
  history: "按次授权房间历史汇总",
  audio_route: "向指定设备播报",
  receipts: "本插件的动作回执",
  social: "点赞、分享和 PK 状态",
  handoff: "经主播逐次确认的插件间转交",
};
export const effects: Record<string, string> = {
  marker: "剪辑标记",
  save_replay: "保存回放",
  routed_speech: "指定设备播报",
  note: "提醒",
  task: "待办",
  handoff: "转交建议",
  service: "提交服务",
  reply: "回复",
  highlight: "上屏建议",
  scene: "切换场景",
  speech: "朗读",
  vts_hotkey: "热键",
  vts: "表情",
};
type Checkpoints = Record<string, { digest: string; summary: string }>;
let checkpoints: Promise<Checkpoints> | undefined;
export async function exampleSummary(id: string, digest: string) {
  checkpoints ??= json<Checkpoints>("sdk/checkpoints.json").catch(() => ({}));
  const example = (await checkpoints)[id];
  return example?.digest === digest ? example.summary : "";
}
export const templates = {
  rundown: "直播流程单 · 动态列表",
  ideas: "灵感收集板 · 消息与快捷键",
  relay: "互动转交台 · 插件联动",
  clipdesk: "剪辑标记台",
  watchdesk: "设备巡检板",
  loyalty: "常客与贡献",
  earpiece: "耳返提醒",
  stageclock: "环节倒计时",
  producer: "房管协作台",
  signals: "跨台反馈台",
  votegrid: "双选互动板",
  interpreter: "跨台翻译助手",
  copilot: "回复草稿助手",
  backers: "跨台支持清单",
  avcheck: "主房间反馈",
};
export function localExample(id: string) {
  const name = id.split(".").at(-1) ?? "";
  return id === "org.danmakuhime." + name && hasKey(templates, name)
    ? name
    : null;
}
export function format(v = 0, unit?: string) {
  if (unit === "cents") return "¥" + (v / 100).toFixed(2);
  if (unit === "seconds") return Math.floor(v / 60) + " 分 " + (v % 60) + " 秒";
  return String(v) + (unit === "points" ? " 分" : "");
}
export function addList(
  el: HTMLElement,
  b: DisplayBlock,
  panel: string,
  index: number,
  append: (event: ReplayEvent) => void,
  locked = false,
) {
  const part = node("section", "case-list");
  const ops = b.actions ?? [],
    rows = b.rows ?? [];
  const labels = {
    first: "置顶",
    up: "上移",
    down: "下移",
    remove: "移除",
    undo: "撤销上一步",
  };
  const act = (op: ListAction, row: number, disabled: boolean) => {
    const ctl = button(labels[op], "soft", () =>
      append({ kind: "list", panel, block: index, op, row }),
    );
    ctl.disabled = locked || disabled || !!b.invalid;
    if (op !== "undo")
      ctl.setAttribute("aria-label", labels[op] + "第 " + (row + 1) + " 项");
    return ctl;
  };
  part.append(
    node(
      "div",
      "row",
      node("b", "", b.label + " · " + rows.length),
      ops.includes("undo") ? act("undo", 0, !b.undo) : null,
    ),
  );
  if (b.invalid) part.append(node("small", "error", "请检查清单格式和长度。"));
  else if (!rows.length) part.append(node("small", "sub", "清单为空"));
  else
    for (const [i, item] of rows.entries()) {
      const title = node(
        "div",
        "",
        node("b", "", i + 1 + ". " + (item.text || "无标题")),
        item.detail ? node("small", "", item.detail) : null,
      );
      const actions = ops
        .filter((k) => k !== "undo")
        .map((k) =>
          act(
            k,
            i,
            ((k === "first" || k === "up") && i === 0) ||
              (k === "down" && i === rows.length - 1),
          ),
        );
      part.append(node("div", "row", title, node("div", "row", ...actions)));
    }
  el.append(part);
}
export function ring(
  b: DisplayBlock,
  accent = "var(--ink,var(--color,var(--accent)))",
) {
  const percent = Math.max(
    0,
    Math.min(100, b.goal ? Math.round((100 * (b.value ?? 0)) / b.goal) : 0),
  );
  const el = node("span", "dh-ring", node("b", "", percent + "%"));
  el.setAttribute("role", "progressbar");
  el.setAttribute("aria-label", b.label);
  el.setAttribute("aria-valuenow", String(percent));
  el.setAttribute("aria-valuemax", "100");
  el.style.setProperty("--dh-angle", percent + "%");
  el.style.setProperty("--dh-ring", accent);
  return el;
}
export function layout(el: HTMLElement, appearance?: Panel["appearance"]) {
  if (!appearance) return;
  const { anchor, width, motion } = appearance;
  if (["left", "right", "center"].includes(anchor)) el.dataset.anchor = anchor;
  if (Number.isInteger(width) && width >= 25 && width <= 100)
    el.style.width = width + "%";
  if (["rise", "fade", "pulse", "none"].includes(motion))
    el.dataset.motion = motion;
}
export function meter(v = 0, n = 0) {
  const el = node("span", "track"),
    fill = node("i");
  fill.style.width = Math.max(0, Math.min(100, n ? (100 * v) / n : 0)) + "%";
  el.append(fill);
  return el;
}
