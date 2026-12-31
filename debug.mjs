import { buttonCaption, privateText } from "./sdk/display.mjs";
// Local developer preview. File contents are only read into memory.
import {
  $,
  addList,
  ring,
  layout,
  button,
  clientNote,
  effects,
  grant,
  json,
  exampleSummary,
  message,
  node,
  save,
} from "./ui.mjs";
import { mountFlow } from "./sdk/flow-view.mjs";
import { asScenario } from "./sdk/scenario.mjs";
import { openDesktopExport } from "./desktop.mjs";
import { normalize } from "./sdk/contract.mjs";
import { publicCompatibility } from "./sdk/versions.mjs";
import { replayPackage } from "./sdk/debug.mjs";
import { verifyCatalog, verifyPackage, fingerprint } from "./sdk/catalog.mjs";

const published = json("sdk/capabilities.json")
  .then((c) => c.publicClient)
  .catch(() => null);
const field = $("#events"),
  screen = $("#screen"),
  run = $("#run"),
  trust = $("#trust");
const reasons = {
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
const labels = {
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
  devices: "设备状态",
  history: "历史汇总",
  receipt: "执行结果",
  pk: "PK 动态",
  timer: "计时器",
  devices: "设备状态",
  receipt: "操作回执",
  history: "历史汇总",
};
const empty = {
  events: [{ kind: "chat", viewer: "A", content: "你好", after: 0 }],
};
let pkg = null,
  original = empty,
  data,
  rows = [],
  catalog = null,
  generation = 0,
  at = 0,
  isPublic = false,
  pending = false;

function tell(text = "", bad = false) {
  message($("#notice"), text, bad);
}
function fail(e) {
  tell(e.message || "请检查插件包和模拟事件", true);
}
function update() {
  run.disabled = !pkg || pending || (!!pkg.wasm && !trust.checked);
  run.textContent = pending ? "演练中…" : "运行演练";
  $("#last").hidden = !data || at === rows.length;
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
async function fileJSON(f, limit) {
  if (!f || f.size > limit * 1024) throw Error("文件上限 " + limit + " KiB");
  return JSON.parse(await f.text());
}
async function usePackage(readPackage, readExample, fromMarket = false) {
  const previous = { id: pkg?.id, text: field.value, original };
  clearPackage();
  const id = generation;
  try {
    const input = await readPackage(),
      unsigned = normalize(input);
    const signed = Object.hasOwn(input, "publisher");
    if (signed) await verifyPackage(unsigned, input.publisher);
    const full = signed
      ? {
          ...unsigned,
          publisher: {
            key: input.publisher.key,
            signature: input.publisher.signature,
          },
        }
      : unsigned;
    const digest = await fingerprint(full);
    const embedded = full.program?.demo;
    const sample = embedded
      ? asScenario(embedded)
      : readExample
        ? await readExample(full)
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
          " · SDK v" +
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
        signed
          ? node("small", "", "发布公钥", node("code", "", full.publisher.key))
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
async function choose(id) {
  const item = catalog?.items.find((x) => x.package.id === id);
  if (!item) {
    clearPackage();
    return;
  }
  $("#package").value = "";
  $("#catalog").value = id;
  await usePackage(
    () => item.package,
    async (p) => {
      if (!(await exampleSummary(p.id, item.digest))) return empty;
      if (p.id.startsWith("org.danmakuhime."))
        return json(
          p.api === 3 ? "sdk/v3/replay.json" : "sdk/examples/replay.json",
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
function append(e) {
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
function block(b, canInteract, panel, index) {
  const box = node("div", "");
  box.style.setProperty("--span", b.span || 1);
  const manual = (input) =>
    append({
      kind: "button",
      content: b.rule,
      ...(input == null ? {} : { input }),
    });
  const frame = data.trace?.at(-1);
  const locked =
    at !== rows.length ||
    !!b.disabled ||
    frame?.enabled === false ||
    frame?.connected === false;
  if (b.kind === "list" && canInteract) {
    addList(box, b, panel, index, append, locked);
  } else if (b.kind === "button" && canInteract) {
    box.classList.add("lab-control");
    const btn = button(buttonCaption(b), "btn", () => manual());
    btn.disabled = locked;
    box.append(btn);
  } else if (b.kind === "input" && canInteract) {
    const f = node("input", "");
    f.maxLength = 256;
    f.placeholder = "输入模拟内容";
    const submit = button("提交", "soft", () => {
      if (f.value.trim()) manual(f.value);
    });
    submit.disabled = f.disabled = locked;
    box.append(node("label", "", b.label, f), submit);
  } else {
    box.append(node("small", "", b.label));
    if (b.kind === "data") box.append(node("span", "", privateText(b) || "—"));
    if (b.kind === "ring" && b.goal > 0) box.append(ring(b, "var(--color)"));
    if (b.kind === "value" || b.kind === "bar" || b.kind === "ring")
      box.append(
        node("b", "", String(b.value) + (b.goal ? " / " + b.goal : "")),
      );
    if (b.kind === "ranking")
      box.append(
        node(
          "span",
          "",
          b.top
            .map((v, i) => i + 1 + ". " + v.name + " · " + v.value)
            .join("　") || "暂无排行",
        ),
      );
  }
  return box;
}
function paint() {
  if (!data) return;
  $("#private").setAttribute("aria-pressed", String(!isPublic));
  $("#public").setAttribute("aria-pressed", String(isPublic));
  screen.replaceChildren();
  const panels = data.cards.filter((c) => c.kind === "panel"),
    shown = new Set();
  for (const c of panels) {
    const p = isPublic ? c.overlay : c.panel;
    if (!p) continue;
    const grid = node("div", "lab-grid", node("h3", "", c.title));
    grid.style.setProperty("--color", p.accent);
    grid.style.setProperty("--cols", p.columns);
    if (isPublic) layout(grid, p.appearance);
    for (const [idx, item] of p.blocks.entries())
      grid.append(block(item, !isPublic, c.id, idx));
    screen.append(grid);
    for (const b of pkg.program.panels.find((v) => v.id === c.id).blocks)
      if (b.metric) shown.add(b.metric);
  }
  if (!isPublic) {
    for (const c of data.cards.filter(
      (c) => c.kind !== "panel" && !shown.has(c.id),
    )) {
      const grid = node(
        "div",
        "lab-grid",
        block(
          {
            ...c,
            label: c.title,
            kind: c.kind === "ranking" ? c.kind : "value",
          },
          false,
        ),
      );
      grid.style.setProperty("--cols", 1);
      screen.append(grid);
    }
  }
  if (!screen.childNodes.length)
    screen.append(
      node(
        "p",
        "",
        isPublic
          ? "当前插件没有声明公开面板区块。单独的统计组件由主播在应用中管理。"
          : "此包没有面板或统计组件，请查看动作与事件记录。",
      ),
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
  $("#inspect").hidden = isPublic;
  $("#raw").textContent = isPublic ? "" : JSON.stringify(data, null, 2);
  $("#interact").hidden = isPublic || !pkg.permissions.includes("chat");
  $("#add").disabled = at !== rows.length;
  const group = $("#boundaries");
  group.hidden = isPublic || pkg.api === 1;
  group.replaceChildren();
  if (!group.hidden) {
    const f = data.trace?.at(-1);
    const controls = [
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

function drawTrace(s) {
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
              reasons[step.reason] ||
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
  if (selected)
    list.scrollTop =
      selected.offsetTop - list.offsetTop - list.clientHeight / 2;
}
async function preview(until) {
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
$("#catalog").onchange = (e) => void choose(e.target.value);
$("#package").onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $("#catalog").value = "";
  e.target.value = "";
  void usePackage(() => fileJSON(f, 768));
};
$("#load").onclick = () => $("#fixture").click();
$("#fixture").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = "";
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
$("#add").onclick = () => {
  const chat = $("#chat"),
    sender = $("#sender").value.trim();
  if (!sender || !chat.value.trim())
    return tell("请填写模拟观众和消息。", true);
  append({ kind: "chat", viewer: sender, content: chat.value });
};
$("#private").onclick = () => {
  isPublic = false;
  paint();
};
$("#public").onclick = () => {
  isPublic = true;
  paint();
};
$("#restore").onclick = () => {
  clearResults();
  tell();
  field.value = JSON.stringify(original, null, 2);
};
$("#desktop-events").onclick = () => {
  try {
    openDesktopExport(scenario(), pkg);
  } catch (e) {
    fail(e);
  }
};
$("#save").onclick = () => {
  try {
    save("replay.json", scenario());
  } catch (e) {
    fail(e);
  }
};
let loadedFlow = false;
$("#flows").ontoggle = async () => {
  if (loadedFlow || !$("#flows").open) return;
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
$("#last").onclick = () => void preview();
run.onclick = () => void preview();
field.oninput = () => {
  clearResults();
  tell();
};
trust.onchange = () => {
  clearResults();
  tell();
};
$("#try").onclick = () => void choose("org.danmakuhime.signals");
$("#try").disabled = true;
field.value = JSON.stringify(empty, null, 2);
async function start() {
  try {
    catalog = await verifyCatalog(await json("market/catalog.json"));
    for (const item of catalog.items)
      $("#catalog").append(new Option(item.package.name, item.package.id));
    $("#catalog-state").textContent =
      "已核验 " + catalog.items.length + " 个市场包";
    if ($("#try")) $("#try").disabled = false;
    if (!pkg && !generation && location.hash)
      await choose(location.hash.slice(1));
  } catch {
    $("#catalog-state").textContent = "目录暂不可用，仍可读取本机安装包。";
  }
}
void start();
