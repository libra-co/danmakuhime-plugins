import { SDK_VERSION } from "../sdk/index.js";
import { plugin, rehearse } from "../sdk/examples/marker.js";
import { messageOf } from "../sdk/values.mjs";
import { $, message, node, read, save } from "./ui.js";

// Highlight a trusted, static example using text nodes. No source from the
// browser is evaluated and the example runs in the normal offline simulator.
function highlight(source: string) {
  const code = $("#sample-code");
  code.replaceChildren();
  const tokens =
    /("(?:\\.|[^"\\])*"|\b(?:export|import|from|function|const|return)\b|\b(?:definePlugin|replayPackage|rehearse)\b|\b\d+\b)/g;
  for (const [index, part] of source.split(tokens).entries()) {
    if (index % 2 === 0) code.append(part);
    else
      code.append(
        node(
          "span",
          part[0] === '"'
            ? "literal"
            : /^(definePlugin|replayPackage|rehearse)$/.test(part)
              ? "method"
              : "keyword",
          part,
        ),
      );
  }
}
function copier(selector: string, source: () => string) {
  const button = $(selector, HTMLButtonElement);
  const label = button.textContent;
  let timer: number | undefined;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(source());
      button.textContent = "已复制";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => (button.textContent = label), 2000);
    } catch {
      message(
        $("#sdk-note"),
        "浏览器未允许复制，请选择下方内容手动复制。",
        true,
      );
      const fallback = $("#sdk-fallback", HTMLTextAreaElement);
      fallback.value = source();
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
    }
  };
  button.disabled = false;
}
let loaded = false;
export async function sdk() {
  if (loaded) return;
  $("#sdk-version").textContent = SDK_VERSION;
  const text = await (await read("sdk/examples/marker.ts")).text();
  const code =
    text.replace('"../index.js"', '"@danmakuhime/sdk"').trim() +
    "\n\nconsole.log((await rehearse()).effects);";
  highlight(code);
  copier("#copy-example", () => code);
  copier("#copy-install", () => $("#install-sdk").textContent);
  copier("#copy-init", () => $("#init-sdk").textContent);
  $("#save-example", HTMLButtonElement).onclick = () =>
    save("marker.ts", code + "\n");
  const run = $("#run-example", HTMLButtonElement);
  run.disabled = false;
  run.onclick = async () => {
    run.disabled = true;
    const result = $("#example-result");
    try {
      const { effects } = await rehearse();
      const marker = effects.find((effect) => effect.effect === "marker");
      if (!marker) throw Error("请核对时间线权限和按钮编号。");
      result.replaceChildren(
        node("span", "pass", "演练通过"),
        node(
          "span",
          "",
          plugin.program.rules[0].label +
            " → " +
            marker.effect +
            " · " +
            marker.text,
        ),
      );
      run.textContent = "再运行一次";
    } catch (e) {
      result.replaceChildren(
        node("span", "error", "演练失败 · " + messageOf(e)),
      );
    } finally {
      run.disabled = false;
    }
  };
  $("#save-example", HTMLButtonElement).disabled = false;
  loaded = true;
}
