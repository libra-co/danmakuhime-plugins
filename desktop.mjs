// Shared by the editor and signed-package debugger. Only an explicit click
// writes the clipboard. A selectable, local preview also works off HTTPS.
import { desktopEvents } from "./sdk/scenario.mjs";
import { button, message, node, save } from "./ui.mjs";

export function openDesktopExport(input) {
  const { events, hasOptions } = desktopEvents(input);
  const text = JSON.stringify(events, null, 2);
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
  area.value = text;
  area.setAttribute("aria-label", "桌面端事件数组");
  const status = node("p", "note");
  status.hidden = true;
  status.setAttribute("role", "status");
  const copy = button(
    "复制全部 " + events.length + " 条事件",
    "btn primary",
    async () => {
      try {
        await navigator.clipboard.writeText(text);
        message(status, "已复制。粘贴到「开发者 · 重放事件」即可运行模拟。");
      } catch {
        area.focus();
        area.select();
        message(
          status,
          "已选中全部事件。按 ⌘ C 或 Ctrl C 复制，也可保存文件。",
        );
      }
    },
  );
  dialog.append(
    node(
      "div",
      "export-content",
      close,
      title,
      node(
        "p",
        "",
        "已安装 → 选择插件 → 本机演练 → 开发者 · 重放事件。粘贴下面的数组，再点「运行模拟」。",
      ),
      node(
        "p",
        "sub",
        hasOptions
          ? "只导出事件。当前文件还包含其他选项，请另行核对设置和权限。先改设置，再粘贴，以免输入被清空。"
          : "这里包含编辑器中的全部模拟事件。先修改插件设置，再粘贴数组，以免输入被清空。",
      ),
      area,
      node(
        "div",
        "row",
        copy,
        button("保存数组", "btn", () => save("desktop-events.json", events)),
      ),
      status,
    ),
  );
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  copy.focus();
}
