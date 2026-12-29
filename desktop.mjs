// Only a deliberate click writes to the clipboard.
import { desktopProject, desktopEvents } from "./sdk/scenario.mjs";
import { button, message, node, save } from "./ui.mjs";

export function openDesktopExport(input) {
  const project = desktopProject(input);
  const { events, hasOptions } = desktopEvents(project);
  const needsLab = events.some(
    (e) =>
      e.expect !== undefined ||
      ["scope", "restart", "list", "access"].includes(e.kind),
  );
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
  let complete = true;
  const format = node("select");
  format.setAttribute("aria-label", "导出格式");
  format.append(
    new Option("完整项目 · 0.5.2 起", "project"),
    new Option(
      needsLab ? "事件数组 · 含 0.5.2 专用操作" : "仅事件数组 · 兼容 0.5.1",
      "events",
    ),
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
    hint.textContent = complete
      ? "包含全部事件和本次模拟参数。请勿填入真实账号、密钥或观众信息。"
      : [
          needsLab
            ? "模拟换场、授权、重启和列表操作需要 0.5.2。"
            : "0.5.1 请粘贴到已安装插件的「开发者 · 重放事件」。",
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
      node(
        "p",
        "",
        "在弹幕姬 0.5.2 打开「插件实验室」，选择同一个插件，读取 JSON 或粘贴下面的内容，再点「运行模拟」。",
      ),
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
