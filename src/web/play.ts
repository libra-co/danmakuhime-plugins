import { typeScriptExample } from "../sdk/source.mjs";
import { renderCards } from "./panels.js";
import {
  $,
  all,
  node,
  save,
  message,
  json,
  templates,
  effects,
  grant,
} from "./ui.js";
import { asScenario } from "../sdk/scenario.mjs";
import { exampleProject, localStarters } from "../sdk/starter.mjs";
import { openDesktopExport } from "./desktop.js";
import { toWire } from "../sdk/version.mjs";
import { normalize } from "../sdk/contract.mjs";
import { simulate } from "../sdk/replay.mjs";
import type {
  Manifest,
  ReplayResult,
  ReplayEvent,
  Scenario,
} from "../sdk/index.js";
import { hasKey, isRecord, parseJson, messageOf } from "../sdk/values.mjs";
const manifest = () => {
  const data = parseJson($("#manifest", HTMLTextAreaElement).value);
  if (!isRecord(data)) throw Error("请填写插件清单");
  return data;
};
const scenario = () =>
  asScenario(JSON.parse($("#scenario", HTMLTextAreaElement).value));
const tell = (value = "", bad = false) => message($("#play-note"), value, bad);
let template = "",
  view = "private",
  mode = "form",
  current: ReplayResult | null = null,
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
function tab(value = "form") {
  mode = value;
  $("#download-src").textContent =
    value === "scenario" ? "保存演练 JSON" : "保存清单 JSON";
  $("#desktop-events", HTMLButtonElement).hidden = value !== "scenario";
  for (const b of all("[data-tab]")) {
    const yes = b.dataset.tab === value;
    b.setAttribute("aria-pressed", String(yes));
    $("#" + b.dataset.tab).hidden = !yes;
  }
  if (value === "form") form();
}
function fail(e: unknown) {
  current = null;
  $("#result").replaceChildren(node("p", "empty", "请先修正错误。"));
  $("#edit-state").textContent = "演练未完成";
  tell(messageOf(e) || "请检查输入内容", true);
}
function form() {
  const root = $("#form");
  root.replaceChildren();
  try {
    const p = manifest();
    if (!Array.isArray(p?.permissions)) throw Error("插件清单缺少权限数组");
    function field(
      box: Record<string, unknown>,
      key: string,
      label: string,
      type = "text",
    ) {
      const id = box[key],
        input = node("input");
      input.type = type;
      if (type === "checkbox") input.checked = !!id;
      else input.value = String(id ?? "");
      if (type === "number") {
        input.min = "1";
        input.max = "100000000";
        input.step = "1";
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
        $("#manifest", HTMLTextAreaElement).value = JSON.stringify(p, null, 2);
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
    const fields = isRecord(p.program) ? p.program.fields : undefined;
    if (fields !== undefined && !Array.isArray(fields))
      throw Error("设置项格式错误");
    for (const f of fields ?? []) {
      if (!isRecord(f)) throw Error("请核对设置项");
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
        ...p.permissions.map((k: unknown) =>
          node(
            "span",
            "",
            typeof k === "string" && hasKey(grant, k) ? grant[k] : String(k),
          ),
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
      node("p", "error", "请先在插件清单中修正 JSON。" + messageOf(e)),
    );
  }
}
function appendEvent(e: ReplayEvent) {
  try {
    const s = scenario();
    if (!Array.isArray(s.events) || s.events.length >= 50)
      throw Error("演练最多 50 条事件，请在模拟事件中删减后再试。");
    const t = s.events.reduce(
      (max, e) => Math.max(max, Number(e.after || 0)),
      0,
    );
    const n = s.events.length + 1;
    const after = Math.min(86400, t + 1);
    if (e.kind === "chat" || e.kind === "source_chat")
      s.events.push({
        ...e,
        after,
        viewer: "demo-" + n,
        event_id: "user-" + n,
      });
    else s.events.push({ ...e, after });
    $("#scenario", HTMLTextAreaElement).value = JSON.stringify(s, null, 2);
    changed();
    run();
  } catch (err) {
    fail(err);
  }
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
  renderCards(area, cards, live, appendEvent, normalize(manifest()).program);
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
    if (p.publisher || p.wasm || ![2, 3].includes(Number(toWire(p).api)))
      throw Error(
        "这里编辑未签名且不带模块的 SDK v1 源清单。请在「调试安装包」中打开成品。",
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
  const input = $("#chat", HTMLInputElement),
    platform = $("#chat-source", HTMLSelectElement).value;
  if (!input.value.trim()) {
    input.focus();
    return;
  }
  if (
    platform !== "main" &&
    platform !== "youtube" &&
    platform !== "twitch" &&
    platform !== "bilibili"
  )
    return;
  appendEvent({
    kind: platform === "main" ? "chat" : "source_chat",
    ...(platform === "main" ? {} : { platform }),
    content: input.value,
  });
  if (current) input.value = "";
}
async function choose(name: string) {
  if (!Object.hasOwn(templates, name)) name = "signals";
  if (
    dirty &&
    !window.confirm("更换模板会覆盖当前编辑内容。已经保存源码了吗？")
  ) {
    $("#templates", HTMLSelectElement).value = template;
    history.replaceState(null, "", "#play/" + template);
    return;
  }
  const n = ++seq;
  const base = localStarters.includes(name) ? "sdk/starter/" : "sdk/recipes/";
  const p = await json<Manifest>(base + name + ".json");
  const s =
    p.program?.demo ??
    exampleProject(
      name,
      await json<Scenario>(
        base + (name === "rundown" ? "rundown-replay.json" : "replay.json"),
      ),
    );
  if (n !== seq) return;
  template = name;
  $("#demo-state", HTMLButtonElement).hidden = name !== "rundown";
  dirty = false;
  p.id = "dev.example." + name;
  p.author = "本地作者";
  $("#templates", HTMLSelectElement).value = name;
  $("#manifest", HTMLTextAreaElement).value = JSON.stringify(p, null, 2);
  $("#scenario", HTMLTextAreaElement).value = JSON.stringify(s, null, 2);
  $("#chat", HTMLInputElement).value = "";
  $("#chat-source", HTMLSelectElement).value = "main";
  $("#chat", HTMLInputElement).placeholder = String(
    p.program.fields?.find(
      (f) =>
        f.kind === "text" &&
        p.program.rules.some((r) => r.equals === "$" + f.id),
    )?.default || "尝试一条消息",
  );
  tab("form");
  show("private");
  run();
}
function show(value = "private") {
  view = value;
  for (const b of all("[data-view]"))
    b.setAttribute("aria-pressed", String(b.dataset.view === value));
  display();
}
function setup() {
  for (const [id, label] of Object.entries(templates))
    $("#templates", HTMLSelectElement).append(new Option(label, id));
  $("#templates", HTMLSelectElement).onchange = () => {
    location.hash = "#play/" + $("#templates", HTMLSelectElement).value;
  };
  $("#demo-state", HTMLButtonElement).onclick = async () => {
    if (
      dirty &&
      !window.confirm("使用换场案例将替换模拟事件。已经保存当前事件了吗？")
    )
      return;
    const id = ++seq;
    try {
      const scene = await json("sdk/starter/rundown-state.json");
      if (id !== seq || template !== "rundown") return;
      $("#scenario", HTMLTextAreaElement).value = JSON.stringify(
        scene,
        null,
        2,
      );
      changed();
      tab("scenario");
      run();
    } catch (e) {
      fail(e);
    }
  };
  $("#restore", HTMLButtonElement).onclick = () =>
    void choose(template).catch(fail);
  for (const b of all("[data-tab]")) b.onclick = () => tab(b.dataset.tab);
  for (const b of all("[data-view]")) b.onclick = () => show(b.dataset.view);
  $("#run", HTMLButtonElement).onclick = run;
  $("#add-chat", HTMLButtonElement).onclick = addChat;
  $("#chat", HTMLInputElement).onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) addChat();
  };
  for (const area of all("#play textarea")) area.oninput = changed;
  $("#build", HTMLButtonElement).onclick = () => {
    if (!run()) return;
    try {
      const pkg = normalize(manifest());
      if (pkg.id.startsWith("org.danmakuhime."))
        throw Error("请先改为自己的插件编号，避免与市场插件冲突。");
      if (pkg.program?.demo) {
        try {
          simulate(pkg, pkg.program.demo);
        } catch (error) {
          throw Error(
            "当前演练通过，随包演练未通过。请同步清单中的 program.demo。" +
              messageOf(error),
          );
        }
      }
      save(pkg.id + ".dhplugin", pkg);
      tell(
        "已生成未签名的测试包。请在兼容版本弹幕姬的「扩展与诊断」中选择「安装本地插件」。",
      );
    } catch (e) {
      fail(e);
    }
  };
  $("#desktop-events", HTMLButtonElement).onclick = () => {
    try {
      openDesktopExport(scenario(), normalize(manifest()));
    } catch (e) {
      fail(e);
    }
  };
  $("#download-ts", HTMLButtonElement).onclick = () => {
    if (!run()) return;
    try {
      save("plugin.ts", typeScriptExample(manifest(), scenario()));
      tell(
        "已生成 plugin.ts，包含清单和当前模拟事件。在 ESM 项目安装独立 SDK 后可直接调用 rehearse()。",
      );
    } catch (error) {
      tell(messageOf(error), true);
    }
  };
  $("#download-src", HTMLButtonElement).onclick = () => {
    const events = mode === "scenario";
    save(
      events ? "replay.json" : "manifest.json",
      $(events ? "#scenario" : "#manifest", HTMLTextAreaElement).value,
    );
    tell(
      events
        ? "已保存 replay.json。到 Mac 演练时，先打开对应的插件包，再导入这份模拟事件。"
        : "已保存 manifest.json，供 SDK 编辑和打包。要在 Mac 上试用，请点「生成测试包」。模拟事件可单独保存。",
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
export async function play(id?: string) {
  if (!$("#templates", HTMLSelectElement).options.length) setup();
  if (!template || (id && id !== template)) await choose(id || "signals");
  else history.replaceState(null, "", "#play/" + template);
}
