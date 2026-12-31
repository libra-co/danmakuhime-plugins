import { assertArtifact } from "../sdk/version.mjs";
import { renderCards } from "./panels.js";
// Local developer preview. File contents are only read into memory.
import {
  $,
  button,
  clientNote,
  effects,
  grant,
  json,
  exampleSummary,
  message,
  node,
  save,
} from "./ui.js";
import { mountFlow } from "../sdk/flow-view.mjs";
import { asScenario } from "../sdk/scenario.mjs";
import { openDesktopExport } from "./desktop.js";
import { normalize } from "../sdk/contract.mjs";
import { publicCompatibility } from "../sdk/versions.mjs";
import { replayPackage } from "../sdk/debug.mjs";
import { verifyCatalog, verifyPackage, fingerprint } from "../sdk/catalog.mjs";

import type {
  ReleaseSnapshot,
  PluginPackage,
  ReplayEvent,
  TraceStep,
  TracedResult,
  Scenario,
} from "../sdk/index.js";
import type { Catalog } from "../sdk/catalog.mjs";
import { parseJson, messageOf } from "../sdk/values.mjs";
const published = json<{ publicClient: ReleaseSnapshot }>(
  "sdk/capabilities.json",
)
  .then((c) => c.publicClient)
  .catch(() => null);
const field = $("#events", HTMLTextAreaElement),
  screen = $("#screen"),
  run = $("#run", HTMLButtonElement),
  trust = $("#trust", HTMLInputElement);
const reasons: Record<string, string> = {
  offline: "连接已断开",
  source: "未授权来源",
  scope: "切换范围",
  restart: "重启实例",
  access: "调整授权",
  duplicate: "重复事件",
  permission: "未授权该事件",
  subscription: "未订阅此输入",
  selector: "模块未选中",
  condition: "条件或口令未满足",
  member_cooldown: "观众冷却中",
  once: "本周期已计入",
  recovered: "补回事件不产生实时操作",
  threshold: "未首次达标",
  already_started: "计时已开始",
  not_started: "缺少起点",
  amount: "增量为零",
};
const labels: Record<string, string> = {
  list: "清单操作",
  scope: "切换房间或场次",
  restart: "重启实例",
  access: "模拟授权",
  chat: "弹幕",
  source_chat: "额外频道",
  button: "手动操作",
  connect: "连接",
  disconnect: "断开",
  gift: "礼物",
  source_support: "其他频道支持",
  superchat: "醒目留言",
  start: "开播",
  stop: "下播",
  service_result: "服务回执",
  like: "点赞",
  share: "分享",
  pk: "PK 动态",
  timer: "计时器",
  devices: "设备状态",
  receipt: "操作回执",
  history: "历史汇总",
};
const empty: Scenario = {
  events: [{ kind: "chat", viewer: "A", content: "你好", after: 0 }],
};
let pkg: PluginPackage | null = null,
  original: Scenario = empty,
  data: TracedResult | null = null,
  rows: TraceStep[] = [],
  catalog: Catalog | null = null,
  generation = 0,
  at = 0,
  isPublic = false,
  pending = false;

function tell(text = "", bad = false) {
  message($("#notice"), text, bad);
}
function fail(e: unknown) {
  tell(messageOf(e) || "请检查插件包和模拟事件", true);
}
function update() {
  run.disabled = !pkg || pending || (!!pkg.wasm && !trust.checked);
  run.textContent = pending ? "演练中…" : "运行演练";
  $("#last", HTMLButtonElement).hidden = !data || at === rows.length;
}
function clearResults() {
  generation++;
  pending = false;
  data = null;
  at = 0;
  rows = [];
  screen.replaceChildren(node("p", "", "重新运行后查看当前结果。"));
  for (const sel of ["#views", "#interact", "#inspect", "#boundaries"])
    $(sel).hidden = true;
  for (const sel of ["#actions", "#position", "#raw", "#timeline"])
    $(sel).replaceChildren();
  update();
}
function clearPackage() {
  pkg = null;
  isPublic = false;
  trust.checked = false;
  $("#wasm-trust").hidden = true;
  $("#package-info").hidden = true;
  $("#package-info").replaceChildren();
  field.value = "";
  original = empty;
  clearResults();
  tell();
}
async function fileJSON(f: File, limit: number) {
  if (!f || f.size > limit * 1024) throw Error("文件上限 " + limit + " KiB");
  return parseJson(await f.text());
}
async function usePackage(
  readPackage: () => unknown,
  readExample?: (pkg: PluginPackage) => Promise<unknown>,
  fromMarket = false,
) {
  const previous = { id: pkg?.id, text: field.value, original };
  clearPackage();
  const id = generation;
  try {
    const input = await readPackage(),
      unsigned = normalize(input);
    assertArtifact(input);
    const signed = Object.hasOwn(input, "publisher");
    const publisher = signed
      ? await verifyPackage(unsigned, input.publisher)
      : undefined;
    const full: PluginPackage = publisher
      ? { ...unsigned, publisher }
      : unsigned;
    const digest = await fingerprint(full);
    const embedded = full.program?.demo;
    const sample = embedded
      ? asScenario(embedded)
      : readExample
        ? asScenario(await readExample(full))
        : empty;
    if (id !== generation) return;
    const revoked = catalog?.revocations.find(
      (w) =>
        ({ digest, id: full.id, publisher: full.publisher?.key })[w.kind] ===
        w.value,
    );
    if (revoked) throw Error("目录已撤回此包，停止演练。" + revoked.reason);
    const info = $("#package-info");
    const summary = await exampleSummary(full.id, digest);
    if (id !== generation) return;
    const release = node("div", "sub", "正在核对正式版…");
    // A slow or unavailable release record never blocks local rehearsal.
    void published.then((v) =>
      release.replaceWith(clientNote(publicCompatibility(full, v))),
    );
    info.replaceChildren(
      node("strong", "", full.name + " · " + full.version),
      node("span", "sub", "需要弹幕姬 " + full.requires),
      release,
      ...(summary ? [node("p", "sub", "示例预期 · " + summary)] : []),
      node(
        "span",
        "sub",
        embedded
          ? "随包演练 · " + embedded.events.length + " 条事件"
          : sample === empty
            ? "未匹配专用演练，可导入作者提供的事件文件。"
            : "已匹配专用演练",
      ),
      node(
        "span",
        "sub",
        full.author +
          " · 包格式 " +
          full.api +
          " · " +
          (full.wasm ? "WebAssembly" : "声明式"),
      ),
      node(
        "span",
        "",
        fromMarket
          ? "目录和作者签名均已验证"
          : signed
            ? "签名匹配，请自行核对作者公钥"
            : "未签名，请确认来源",
      ),
      node(
        "details",
        "",
        node("summary", "", "权限与文件指纹"),
        node("p", "sub", full.permissions.map((k) => grant[k] || k).join("、")),
        publisher
          ? node("small", "", "发布公钥", node("code", "", publisher.key))
          : null,
        node("small", "", "规范化包 SHA-256", node("code", "", digest)),
      ),
    );
    info.hidden = false;
    $("#wasm-trust").hidden = !full.wasm;
    const keep =
      !fromMarket &&
      previous.text.trim() &&
      (!previous.id || previous.id === full.id) &&
      (previous.text !== JSON.stringify(previous.original, null, 2) ||
        (!embedded && previous.original !== empty));
    original = keep && !embedded ? previous.original : sample;
    field.value = keep ? previous.text : JSON.stringify(original, null, 2);
    pkg = full;
    update();
    if (full.wasm)
      tell(
        (keep && previous.id ? "已保留事件。" : "") +
          "已核对文件，尚未运行模块。请先确认来源。",
      );
    else if (fromMarket) await preview();
    else if (keep && embedded)
      tell("已保留编辑中的事件。点「恢复示例」载入本版本的随包演练。");
  } catch (e) {
    if (id === generation) {
      field.value = previous.text;
      original = previous.original;
      fail(e);
    }
  }
}
async function choose(id: string) {
  const item = catalog?.items.find((x) => x.package.id === id);
  if (!item) {
    clearPackage();
    return;
  }
  $("#package", HTMLInputElement).value = "";
  $("#catalog", HTMLSelectElement).value = id;
  await usePackage(
    () => item.package,
    async (p) => {
      if (!(await exampleSummary(p.id, item.digest))) return empty;
      if (p.id.startsWith("org.danmakuhime."))
        return json(
          p.api === 3 ? "sdk/recipes/replay.json" : "sdk/examples/replay.json",
        );
      try {
        return await json(
          "market/replays/" + encodeURIComponent(p.id) + ".json",
        );
      } catch {
        return empty;
      }
    },
    true,
  );
}
const scenario = () => asScenario(JSON.parse(field.value));
function append(e: ReplayEvent) {
  if (pending) return;
  try {
    const s = scenario();
    if (s.events.length === 50) throw Error("已到 50 条上限，先删减模拟事件。");
    if (at !== rows.length) throw Error("请先回到最后一条再追加操作。");
    e.after = Math.min(
      86400,
      1 + Math.max(0, ...s.events.map((v) => Number(v.after ?? 0))),
    );
    s.events.push(e);
    field.value = JSON.stringify(s, null, 2);
    void preview();
  } catch (e) {
    fail(e);
  }
}
function paint() {
  if (!data || !pkg) return;
  $("#private", HTMLButtonElement).setAttribute(
    "aria-pressed",
    String(!isPublic),
  );
  $("#public", HTMLButtonElement).setAttribute(
    "aria-pressed",
    String(isPublic),
  );
  screen.replaceChildren();
  const frame = data.trace?.at(-1);
  renderCards(
    screen,
    data.cards,
    isPublic,
    append,
    pkg.program,
    at !== rows.length ||
      rows.length >= 50 ||
      frame?.enabled === false ||
      frame?.connected === false,
  );
  $("#actions").replaceChildren();
  if (!isPublic && data.effects.length) {
    $("#actions").append(
      node("h3", "", "候选动作 · 仅模拟"),
      ...data.effects.map((e) =>
        node("p", "", (effects[e.effect] || e.effect) + " · " + e.text),
      ),
    );
  }
  $("#inspect", HTMLDetailsElement).hidden = isPublic;
  $("#raw").textContent = isPublic ? "" : JSON.stringify(data, null, 2);
  $("#interact").hidden = isPublic || !pkg.permissions.includes("chat");
  $("#add", HTMLButtonElement).disabled = at !== rows.length;
  const group = $("#boundaries");
  group.hidden = isPublic || pkg.api === 1;
  group.replaceChildren();
  if (!group.hidden) {
    const f = data.trace?.at(-1);
    const controls: [string, ReplayEvent][] = [
      [
        f?.connected === false ? "模拟重连" : "模拟断开",
        { kind: f?.connected === false ? "connect" : "disconnect" },
      ],
      [
        f?.enabled === false ? "恢复模拟授权" : "模拟撤权",
        { kind: "access", grants: f?.enabled === false ? pkg.permissions : [] },
      ],
      ["模拟重启", { kind: "restart" }],
      [
        "模拟换场",
        {
          kind: "scope",
          account: f?.account ?? "demo",
          room: f?.room ?? "demo",
          session: "第 " + (at + 1) + " 场",
        },
      ],
    ];
    for (const [label, event] of controls) {
      const btn = button(label, "soft", () => append(event));
      btn.disabled = at !== rows.length || rows.length >= 50;
      group.append(btn);
    }
  }
}

function drawTrace(s: Scenario) {
  const list = $("#timeline");
  list.replaceChildren(
    ...rows.map((step) => {
      const v = s.events[step.index - 1];
      const desc =
        step.reason === "recovered"
          ? reasons.recovered
          : step.applied.length
            ? "命中 " + step.applied.join("、")
            : reasons[step.skipped[0]?.reason] ||
              reasons[step.reason ?? ""] ||
              "未命中";
      const btn = button("", "", () => void preview(step.index));
      btn.setAttribute("aria-current", String(step.index === at));
      const summary = [labels[step.kind] || step.kind, v?.content]
        .filter(Boolean)
        .join(" · ");
      btn.append(
        node("small", "", String(step.index).padStart(2, "0")),
        node("b", "", summary.slice(0, 90)),
        node("span", "", desc),
      );
      return node("li", "", btn);
    }),
  );
  const selected = list.children[at - 1];
  if (selected instanceof HTMLElement)
    list.scrollTop =
      selected.offsetTop - list.offsetTop - list.clientHeight / 2;
}
async function preview(until?: number) {
  if (!pkg || pending || (pkg.wasm && !trust.checked)) return;
  const id = ++generation;
  pending = true;
  update();
  tell();
  try {
    const s = scenario(),
      part = until ? { ...s, events: s.events.slice(0, until) } : s;
    const result = await replayPackage(pkg, part, {
      allowWasm: trust.checked,
      trace: true,
    });
    if (generation !== id) return;
    at = part.events.length;
    if (!until) rows = result.trace;
    data = result;
    $("#views").hidden = false;
    $("#position").textContent = "第 " + at + " / " + rows.length + " 条";
    drawTrace(s);
    paint();
  } catch (e) {
    if (id === generation) {
      clearResults();
      fail(e);
    }
  } finally {
    if (id === generation) {
      pending = false;
      update();
    }
  }
}
$("#catalog", HTMLSelectElement).onchange = () =>
  void choose($("#catalog", HTMLSelectElement).value);
$("#package", HTMLInputElement).onchange = () => {
  const input = $("#package", HTMLInputElement);
  const f = input.files?.[0];
  if (!f) return;
  $("#catalog", HTMLSelectElement).value = "";
  input.value = "";
  void usePackage(() => fileJSON(f, 768));
};
$("#load", HTMLButtonElement).onclick = () =>
  $("#fixture", HTMLInputElement).click();
$("#fixture", HTMLInputElement).onchange = async () => {
  const input = $("#fixture", HTMLInputElement);
  const f = input.files?.[0];
  if (!f) return;
  input.value = "";
  clearResults();
  const id = generation;
  try {
    const v = await fileJSON(f, 512);
    if (id !== generation) return;
    field.value = JSON.stringify(asScenario(v), null, 2);
    tell("已载入事件，点击运行演练。");
  } catch (e) {
    if (id === generation) fail(e);
  }
};
$("#add", HTMLButtonElement).onclick = () => {
  const chat = $("#chat", HTMLInputElement),
    sender = $("#sender", HTMLInputElement).value.trim();
  if (!sender || !chat.value.trim())
    return tell("请填写模拟观众和消息。", true);
  append({ kind: "chat", viewer: sender, content: chat.value });
};
$("#private", HTMLButtonElement).onclick = () => {
  isPublic = false;
  paint();
};
$("#public", HTMLButtonElement).onclick = () => {
  isPublic = true;
  paint();
};
$("#restore", HTMLButtonElement).onclick = () => {
  clearResults();
  tell();
  field.value = JSON.stringify(original, null, 2);
};
$("#desktop-events", HTMLButtonElement).onclick = () => {
  try {
    openDesktopExport(scenario(), pkg);
  } catch (e) {
    fail(e);
  }
};
$("#save", HTMLButtonElement).onclick = () => {
  try {
    save("replay.json", scenario());
  } catch (e) {
    fail(e);
  }
};
let loadedFlow = false;
$("#flows", HTMLDetailsElement).ontoggle = async () => {
  if (loadedFlow || !$("#flows", HTMLDetailsElement).open) return;
  loadedFlow = true;
  const container = $("#flow-surface");
  try {
    const [sender, receiver, plan] = await Promise.all(
      ["starter/producer.json", "starter/clipdesk.json", "flow.json"].map((k) =>
        json("sdk/" + k),
      ),
    );
    mountFlow(container, { sender, receiver, plan });
  } catch {
    loadedFlow = false;
    container.textContent = "无法加载联动示例，请核对工具箱文件后重新打开。";
  }
};
$("#last", HTMLButtonElement).onclick = () => void preview();
run.onclick = () => void preview();
field.oninput = () => {
  clearResults();
  tell();
};
trust.onchange = () => {
  clearResults();
  tell();
};
$("#try", HTMLButtonElement).onclick = () =>
  void choose("org.danmakuhime.signals");
$("#try", HTMLButtonElement).disabled = true;
field.value = JSON.stringify(empty, null, 2);
async function start() {
  try {
    catalog = await verifyCatalog(await json("market/catalog.json"));
    for (const item of catalog.items)
      $("#catalog", HTMLSelectElement).append(
        new Option(item.package.name, item.package.id),
      );
    $("#catalog-state").textContent =
      "已核验 " + catalog.items.length + " 个市场包";
    const example = document.querySelector("#try");
    if (example instanceof HTMLButtonElement) example.disabled = false;
    if (!pkg && !generation && location.hash)
      await choose(location.hash.slice(1));
  } catch {
    $("#catalog-state").textContent = "目录暂不可用，仍可读取本机安装包。";
  }
}
void start();
