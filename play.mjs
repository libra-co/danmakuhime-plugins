import { buttonCaption, privateText } from "./sdk/display.mjs";
import {
  $,
  addList,
  all,
  node,
  button,
  meter,
  ring,
  layout,
  save,
  message,
  json,
  templates,
  format,
  effects,
  grant,
} from "./ui.mjs";
import { asScenario } from "./sdk/scenario.mjs";
import { exampleProject, localStarters } from "./sdk/starter.mjs";
import { openDesktopExport } from "./desktop.mjs";
import { normalize } from "./sdk/contract.mjs";
import { simulate } from "./sdk/replay.mjs";
const manifest = () => JSON.parse($("#manifest").value);
const scenario = () => asScenario(JSON.parse($("#scenario").value));
const tell = (value = "", bad = false) => message($("#play-note"), value, bad);
let template,
  view = "private",
  mode = "form",
  current,
  dirty = false,
  seq = 0;
function changed() {
  dirty = true;
  current = null;
  $("#edit-state").textContent = "有修改 · 等待运行";
  $("#result").replaceChildren(
    node("p", "empty", "运行演练后查看当前设置的效果。"),
  );
  tell();
}
function tab(value) {
  mode = value;
  $("#desktop-events").hidden = value !== "scenario";
  for (const b of all("[data-tab]")) {
    const yes = b.dataset.tab === value;
    b.setAttribute("aria-pressed", String(yes));
    $("#" + b.dataset.tab).hidden = !yes;
  }
  if (value === "form") form();
}
function fail(e) {
  current = null;
  $("#result").replaceChildren(node("p", "empty", "请先修正错误。"));
  $("#edit-state").textContent = "演练未完成";
  tell(e.message || "请检查输入内容", true);
}
function form() {
  const root = $("#form");
  root.replaceChildren();
  try {
    const p = manifest();
    if (!Array.isArray(p?.permissions)) throw Error("插件清单缺少权限数组");
    function field(box, key, label, type = "text") {
      const id = box[key],
        input = node("input");
      input.type = type;
      if (type === "checkbox") input.checked = !!id;
      else input.value = String(id ?? "");
      if (type === "number") {
        input.min = 1;
        input.max = 100000000;
        input.step = 1;
      }
      if (key === "id" || key === "default") input.maxLength = 80;
      if (key === "author" || key === "name") input.maxLength = 60;
      input.oninput = () => {
        box[key] =
          type === "checkbox"
            ? input.checked
            : type === "number" && input.value !== ""
              ? Number(input.value)
              : input.value;
        $("#manifest").value = JSON.stringify(p, null, 2);
        changed();
      };
      root.append(
        node(
          "label",
          type === "checkbox" ? "tick" : "",
          node("span", "", label),
          input,
        ),
      );
    }
    field(p, "name", "名称");
    field(p, "id", "插件编号");
    field(p, "author", "作者");
    for (const f of p.program?.fields || []) {
      field(
        f,
        "default",
        f.label + (f.kind === "money" ? "（分）" : ""),
        f.kind === "toggle"
          ? "checkbox"
          : f.kind === "text"
            ? "text"
            : "number",
      );
    }
    root.append(
      node("h3", "", "声明权限"),
      node(
        "div",
        "tags",
        ...p.permissions.map((k) =>
          node("span", "", Object.hasOwn(grant, k) ? grant[k] : String(k)),
        ),
      ),
      node(
        "p",
        "sub",
        "在「插件清单」中调整规则、布局或权限。在「模拟事件」里改写演练输入。",
      ),
    );
  } catch (e) {
    root.replaceChildren(
      node("p", "error", "请先在插件清单中修正 JSON。" + e.message),
    );
  }
}
function appendEvent(e) {
  try {
    const s = scenario();
    if (!Array.isArray(s.events) || s.events.length >= 50)
      throw Error("演练最多 50 条事件，请在模拟事件中删减后再试。");
    const t = s.events.reduce(
      (max, e) => Math.max(max, Number(e.after || 0)),
      0,
    );
    const n = s.events.length + 1;
    s.events.push({
      ...e,
      after: Math.min(86400, t + 1),
      viewer: "demo-" + n,
      event_id: "user-" + n,
    });
    $("#scenario").value = JSON.stringify(s, null, 2);
    changed();
    run();
  } catch (err) {
    fail(err);
  }
}
function block(b, panel, index) {
  const el = node("div", "cell");
  el.style.setProperty("--span", String(b.span));
  if (b.kind === "list") {
    addList(el, b, panel, index, appendEvent);
  } else if (b.kind === "button") {
    el.append(
      button(buttonCaption(b), "soft", () =>
        appendEvent({ kind: "button", content: b.rule }),
      ),
    );
  } else if (b.kind === "input") {
    const input = node("input");
    input.maxLength = 256;
    input.placeholder = "只用合成内容尝试";
    input.setAttribute("aria-label", b.label);
    const add = () => {
      if (input.value.trim())
        appendEvent({ kind: "button", content: b.rule, input: input.value });
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) add();
    };
    el.append(
      node("small", "", b.label),
      node("div", "row", input, button("提交", "soft", add)),
    );
  } else if (b.kind === "text" || b.kind === "badge")
    el.append(node("b", b.kind, b.label));
  else {
    el.append(node("small", "", b.label));
    if (b.kind === "data")
      el.append(node("span", "", privateText(b) || "暂无记录"));
    else if (b.kind === "ranking") {
      if (!b.top.length) el.append("暂无记录");
      for (const r of b.top)
        el.append(node("p", "", r.name + " · " + format(r.value, b.unit)));
    } else {
      const detail = ["bar", "ring"].includes(b.kind) && b.goal;
      el.append(
        node(
          "strong",
          "",
          format(b.value, b.unit) +
            (detail ? " / " + format(b.goal, b.unit) : ""),
        ),
      );
      if (detail)
        el.append(b.kind === "ring" ? ring(b) : meter(b.value, b.goal));
    }
  }
  if (b.disabled)
    el.querySelectorAll("input,button").forEach(
      (node) => (node.disabled = true),
    );
  return el;
}
function display() {
  const area = $("#result");
  if (!current) return;
  const { cards, effects: list } = current;
  const live = view === "obs";
  area.replaceChildren();
  if (view === "output") {
    area.append(node("pre", "", JSON.stringify(current, null, 2)));
    return;
  }
  const panels = cards.filter((c) => c.kind === "panel");
  const projections = panels.filter((c) => !live || c.overlay);
  if (live && panels.length) {
    area.append(
      node(
        "p",
        "sub",
        projections.length
          ? "仅预览面板允许公开的区块。主播还需在应用内确认显示。"
          : "这个面板没有可公开区块。",
      ),
    );
  }
  for (const p of projections) {
    const projection = live ? p.overlay : p.panel;
    const grid = node(
      "div",
      "board-grid",
      ...projection.blocks.map((b, i) => block(b, p.id, i)),
    );
    grid.style.setProperty("--cols", String(projection.columns));
    const card = node(
      "div",
      "board" + (live ? " obs" : ""),
      node("h3", "", p.title),
      grid,
    );
    card.style.setProperty("--ink", projection.accent);
    if (live) layout(card, projection.appearance);
    area.append(card);
  }
  if (!panels.length) {
    for (const card of cards) {
      area.append(
        node(
          "div",
          "board" + (live ? " obs" : ""),
          block({
            ...card,
            label: card.title,
            span: 1,
            kind: card.kind === "progress" ? "bar" : card.kind,
          }),
        ),
      );
    }
  }
  if (!live) {
    const log = node(
      "div",
      "trial-effects",
      node("h3", "", "动作预览 · " + list.length),
    );
    for (const e of list.slice(-8))
      log.append(
        node(
          "p",
          "",
          node("b", "", effects[e.effect] || e.effect),
          node("span", "", e.text),
        ),
      );
    if (!list.length)
      log.append(node("small", "", "当前事件没有产生外部动作或提醒。"));
    if (list.length > 8) log.append(node("small", "", "只显示最近 8 个动作。"));
    area.append(log);
  }
}
function run() {
  try {
    const p = manifest(),
      s = scenario();
    if (p.publisher || p.wasm || ![2, 3].includes(p.api))
      throw Error(
        "这里编辑无签名、无模块的 v2 或 v3 源清单。请在「调试安装包」中打开成品。",
      );
    current = simulate(p, s);
    tell();
    display();
    $("#edit-state").textContent = s.events.length + " 条模拟事件 · 已运行";
    return true;
  } catch (e) {
    fail(e);
    return false;
  }
}
function addChat() {
  const input = $("#chat"),
    platform = $("#chat-source").value;
  if (!input.value.trim()) {
    input.focus();
    return;
  }
  appendEvent({
    kind: platform === "main" ? "chat" : "source_chat",
    ...(platform === "main" ? {} : { platform }),
    content: input.value,
  });
  if (current) input.value = "";
}
async function choose(name) {
  if (!Object.hasOwn(templates, name)) name = "signals";
  if (
    dirty &&
    !window.confirm("更换模板会覆盖当前编辑内容。已经保存源码了吗？")
  ) {
    $("#templates").value = template;
    history.replaceState(null, "", "#play/" + template);
    return;
  }
  const n = ++seq;
  const base = localStarters.includes(name) ? "sdk/starter/" : "sdk/v3/";
  const p = await json(base + name + ".json");
  const s =
    p.program?.demo ??
    exampleProject(
      name,
      await json(
        base + (name === "rundown" ? "rundown-replay.json" : "replay.json"),
      ),
    );
  if (n !== seq) return;
  template = name;
  $("#demo-state").hidden = name !== "rundown";
  dirty = false;
  p.id = "dev.example." + name;
  p.author = "本地作者";
  $("#templates").value = name;
  $("#manifest").value = JSON.stringify(p, null, 2);
  $("#scenario").value = JSON.stringify(s, null, 2);
  $("#chat").value = "";
  $("#chat-source").value = "main";
  $("#chat").placeholder =
    p.program.fields?.find(
      (f) =>
        f.kind === "text" &&
        p.program.rules.some((r) => r.equals === "$" + f.id),
    )?.default || "尝试一条消息";
  tab("form");
  show("private");
  run();
}
function show(value) {
  view = value;
  for (const b of all("[data-view]"))
    b.setAttribute("aria-pressed", String(b.dataset.view === value));
  display();
}
function setup() {
  for (const [id, label] of Object.entries(templates))
    $("#templates").append(new Option(label, id));
  $("#templates").onchange = () => {
    location.hash = "#play/" + $("#templates").value;
  };
  $("#demo-state").onclick = async () => {
    if (
      dirty &&
      !window.confirm("使用换场案例将替换模拟事件。已经保存当前事件了吗？")
    )
      return;
    const id = ++seq;
    try {
      const scene = await json("sdk/starter/rundown-state.json");
      if (id !== seq || template !== "rundown") return;
      $("#scenario").value = JSON.stringify(scene, null, 2);
      changed();
      tab("scenario");
      run();
    } catch (e) {
      fail(e);
    }
  };
  $("#restore").onclick = () => void choose(template).catch(fail);
  for (const b of all("[data-tab]")) b.onclick = () => tab(b.dataset.tab);
  for (const b of all("[data-view]")) b.onclick = () => show(b.dataset.view);
  $("#run").onclick = run;
  $("#add-chat").onclick = addChat;
  $("#chat").onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) addChat();
  };
  for (const area of all("textarea")) area.oninput = changed;
  $("#build").onclick = () => {
    if (!run()) return;
    try {
      const pkg = normalize(manifest());
      if (pkg.id.startsWith("org.danmakuhime."))
        throw Error("请先改为自己的插件编号，避免与市场插件冲突。");
      save(pkg.id + ".dhplugin", pkg);
      tell(
        "已生成未签名的测试包。请在兼容版本弹幕姬的「扩展与诊断」中选择「安装本地插件」。",
      );
    } catch (e) {
      fail(e);
    }
  };
  $("#desktop-events").onclick = () => {
    try {
      openDesktopExport(scenario(), manifest());
    } catch (e) {
      fail(e);
    }
  };
  $("#download-src").onclick = () => {
    const events = mode === "scenario";
    save(
      events ? "replay.json" : "manifest.json",
      $(events ? "#scenario" : "#manifest").value,
    );
    tell(
      "已保存" +
        (events ? "模拟事件" : "插件清单") +
        "。另一份文件请切换标签后单独保存。",
    );
  };
  window.addEventListener("keydown", (e) => {
    if (
      !$("#play").hidden &&
      (e.metaKey || e.ctrlKey) &&
      e.key === "Enter" &&
      !e.isComposing
    ) {
      e.preventDefault();
      run();
    }
  });
}
export async function play(id) {
  if (!$("#templates").options.length) setup();
  if (!template || (id && id !== template)) await choose(id || "signals");
  else history.replaceState(null, "", "#play/" + template);
}
