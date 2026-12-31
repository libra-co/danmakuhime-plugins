// Render only the small Markdown subset used by the versioned manuals.
// All author text is inserted as text nodes, including fenced examples.
import { $, node, button, link, read, repo } from "./ui.js";
import { hasKey } from "../sdk/values.mjs";
const chapters = {
  start: ["快速上手", "starter/README.md"],
  typescript: ["TypeScript 开发", "TYPESCRIPT.md"],
  api: ["SDK v1 接口", "API.md"],
  studio: ["双插件调试", "STUDIO.md"],
  workflows: ["直播联动与随包演练", "WORKFLOWS.md"],
  rules: ["规则与组件", "RULES.md"],
  module: ["工具与模块", "README.md"],
  compat: ["版本与迁移", "COMPATIBILITY.md"],
  debug: ["调试安装包", "DEBUGGING.md"],
  submit: ["签名与上架", "PUBLISHING.md"],
};
const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replaceAll(" ", "-");
const manual = new URL("sdk/", location.href);
function destination(path: string, file: string) {
  const url = new URL(path, new URL(file, manual));
  if (url.origin !== location.origin)
    return url.protocol === "https:" ? url.href : repo;
  if (!url.href.startsWith(manual.href)) return url.href;
  const target = url.pathname.slice(manual.pathname.length);
  const item = Object.entries(chapters).find(([, v]) => v[1] === target);
  if (item)
    return "#guide/" + item[0] + (url.hash ? "/" + url.hash.slice(1) : "");
  return url.href;
}
function inline(el: HTMLElement, s: string, file: string): HTMLElement {
  const pieces = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*\*(.+?)\*\*/g;
  let i = 0;
  for (const m of s.matchAll(pieces)) {
    el.append(s.slice(i, m.index));
    i = m.index + m[0].length;
    if (m[1]) el.append(node("code", "", m[1]));
    if (m[2]) {
      const url = destination(m[3], file);
      const a = link(m[2], url);
      if (/\.(?:dhplugin|wat|json|ts)$/.test(url)) a.download = "";
      el.append(a);
    }
    if (m[4]) el.append(inline(node("strong"), m[4], file));
  }
  el.append(s.slice(i));
  return el;
}
function parse(file: string, content: string, key: string) {
  const doc = $("#document"),
    aside = $("#toc");
  const lines = content.split(/\r?\n/);
  doc.replaceChildren();
  aside.replaceChildren(node("strong", "", "本页内容"));
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    if (!s.trim()) continue;
    if (s.startsWith("```")) {
      const code: string[] = [];
      while (++i < lines.length && !lines[i].startsWith("```"))
        code.push(lines[i]);
      const copy = button("复制", "copy", async () => {
        try {
          await navigator.clipboard.writeText(code.join("\n"));
          copy.textContent = "已复制";
        } catch {
          copy.textContent = "请手动复制";
        }
        setTimeout(() => {
          copy.textContent = "复制";
        }, 1800);
      });
      doc.append(
        node(
          "div",
          "listing",
          copy,
          node("pre", "", node("code", "", code.join("\n"))),
        ),
      );
      continue;
    }
    const h = s.match(/^(#{1,4}) (.+)$/);
    if (h) {
      const title = inline(
        node((["h1", "h2", "h3", "h4"] as const)[h[1].length - 1]),
        h[2],
        file,
      );
      title.id = "part-" + slug(title.textContent);
      doc.append(title);
      if (h[1].length === 2)
        aside.append(
          link(
            title.textContent,
            "#guide/" + key + "/" + slug(title.textContent),
          ),
        );
      if (h[1].length === 1)
        document.title = title.textContent + " · 弹幕姬插件";
      continue;
    }
    if (s.startsWith("|")) {
      const table = node("table");
      let first = true;
      while (i < lines.length && lines[i].startsWith("|")) {
        const line = lines[i++];
        if (/^\|[\s|:-]+$/.test(line)) continue;
        const cells = line
          .slice(1, -1)
          .split("|")
          .map((t) => inline(node(first ? "th" : "td"), t.trim(), file));
        table.append(node("tr", "", ...cells));
        first = false;
      }
      doc.append(node("div", "data-table", table));
      i--;
      continue;
    }
    const list = s.match(/^(-|\d+\.) /);
    if (list) {
      const ordered = list[1] !== "-",
        el = node(ordered ? "ol" : "ul");
      const re = ordered ? /^\d+\. / : /^- /;
      while (i < lines.length && re.test(lines[i]))
        el.append(inline(node("li"), lines[i++].replace(re, ""), file));
      doc.append(el);
      i--;
      continue;
    }
    doc.append(inline(node("p"), s, file));
  }
  doc.append(
    node(
      "p",
      "source-line",
      link("在 GitHub 查看源文档 ↗", repo + "/blob/main/sdk/" + file),
    ),
  );
}
let last = 0,
  loaded: string | undefined;
export async function guide(chapter = "start", section?: string) {
  const from = chapter === "v3" ? "api" : chapter === "v2" ? "rules" : chapter;
  const key = hasKey(chapters, from) ? from : "start";
  const n = ++last;
  const nav = $("#chapters");
  nav.replaceChildren();
  for (const [id, [label]] of Object.entries(chapters)) {
    const a = link(label, "#guide/" + id);
    if (id === key) a.setAttribute("aria-current", "page");
    nav.append(a);
  }
  if (loaded !== key) {
    const file = chapters[key][1];
    const text = await (await read("sdk/" + file)).text();
    if (n !== last) return;
    parse(file, text, key);
    loaded = key;
  }
  if (section && !$("#guide").hidden)
    document
      .getElementById("part-" + decodeURIComponent(section))
      ?.scrollIntoView({ block: "start" });
}
