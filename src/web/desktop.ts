// Only a deliberate click writes to the clipboard.
import {
  desktopProject,
  desktopEvents,
  minimumDesktop,
} from "../sdk/scenario.mjs";
import { button, message, node, save } from "./ui.js";

export function openDesktopExport(
  input: unknown,
  pkg: import("../sdk/index.js").CompatibilityTarget | null,
) {
  const project = desktopProject(input);
  const { events, hasOptions } = desktopEvents(project);
  const projectTarget = minimumDesktop(pkg, project, true),
    eventTarget = minimumDesktop(pkg, project, false);
  const label = (v: string | null) => (v ? v + " 起" : "请核对插件版本范围");
  const dialog = node("dialog", "desktop-export");
  const title = node("h2", "", "在弹幕姬里重放");
  title.id = "export-heading";
  dialog.setAttribute("aria-labelledby", title.id);
  const close = button("×", "close", () => dialog.close());
  close.setAttribute("aria-label", "关闭导出");
  const area = node("textarea");
  area.readOnly = true;
  area.spellcheck = false;
  area.rows = 7;
  const status = node("p", "note"),
    hint = node("p", "sub");
  status.hidden = true;
  status.setAttribute("role", "status");
  const instruction = node("p", "");
  let complete = true;
  const format = node("select");
  format.setAttribute("aria-label", "导出格式");
  format.append(
    new Option("完整项目 · " + label(projectTarget), "project"),
    new Option("仅事件数组 · " + label(eventTarget), "events"),
  );
  const copy = button(
    "复制全部 " + events.length + " 条事件",
    "btn primary",
    async () => {
      const original = area.value;
      try {
        await navigator.clipboard.writeText(original);
        if (area.value === original)
          message(status, "已复制。粘贴到演练编辑器即可运行模拟。");
      } catch {
        if (area.value !== original) return;
        area.focus();
        area.select();
        message(
          status,
          "已选中全部内容。按 ⌘ C 或 Ctrl C 复制，也可保存文件。",
        );
      }
    },
  );
  const download = button("保存项目", "btn", () =>
    complete
      ? save("replay.json", project)
      : save("desktop-events.json", events),
  );
  function choose() {
    complete = format.value === "project";
    const required = complete ? projectTarget : eventTarget;
    instruction.textContent = required
      ? required === "0.5.1"
        ? "请在已安装插件的「开发者 · 重放事件」中粘贴数组。"
        : "请在兼容的弹幕姬 " +
          required +
          " 或更新版中，打开插件实验室，选择对应插件或打开 .dhplugin 安装包，再导入演练。"
      : "当前验收版本与这个插件及事件组合不兼容，请核对版本要求。";
    hint.textContent = complete
      ? "包含全部事件和本次模拟参数，不含插件本体。请勿填入真实账号、密钥或观众信息。"
      : [
          "仅导出事件。",
          hasOptions ? "此格式会省略顶层参数与模拟权限。" : "",
        ].join("");
    area.value = JSON.stringify(complete ? project : events, null, 2);
    area.setAttribute(
      "aria-label",
      complete ? "桌面端演练项目" : "桌面端事件数组",
    );
    download.textContent = complete ? "保存项目" : "保存数组";
    copy.textContent = complete
      ? "复制项目 · " + events.length + " 条事件"
      : "复制全部 " + events.length + " 条事件";
    message(status, "");
  }
  format.onchange = choose;
  choose();
  dialog.append(
    node(
      "div",
      "export-content",
      close,
      title,
      instruction,
      node("div", "row", format),
      hint,
      area,
      node("div", "row", copy, download),
      status,
    ),
  );
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  copy.focus();
}
