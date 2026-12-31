import { matchesSearch } from "../sdk/discovery.mjs";
import {
  $,
  all,
  button,
  node,
  link,
  meter,
  grant,
  localExample,
  exampleSummary,
  json,
  save,
  message,
  repo,
} from "./ui.js";
import { verifyCatalog, ratings, issues } from "../sdk/catalog.mjs";
import { simulate } from "../sdk/replay.mjs";

import { supportsPackage, versionParts } from "../sdk/versions.mjs";
import type { Catalog, CatalogItem, Score } from "../sdk/catalog.mjs";
import type { ReleaseSnapshot, SignedPackage } from "../sdk/index.js";
import { hasKey } from "../sdk/values.mjs";
type Listing = CatalogItem & { github: string };
let versionSnapshot: ReleaseSnapshot | null | undefined;
function compatible(p: SignedPackage) {
  const version =
    $("#client-version", HTMLInputElement).value.trim() ||
    versionSnapshot?.version;
  if (!version) return false;
  try {
    return supportsPackage(p, version);
  } catch {
    return false;
  }
}
function hostInfo(p: SignedPackage) {
  const yes = compatible(p);
  const label = node(
    "small",
    "host-result",
    yes ? "版本匹配 · " + p.requires : "可在线试用 · 需 " + p.requires,
  );
  label.dataset.compatible = String(yes);
  return label;
}
function updateClient() {
  const summary = $("#client-summary"),
    title = $("#client-title");
  const input = $("#client-version", HTMLInputElement);
  const selected = input.value.trim();
  const version = selected || versionSnapshot?.version;
  title.textContent = selected
    ? "已选择弹幕姬 " + selected
    : version
      ? "公开正式版 " + version
      : "客户端版本";
  title.title =
    selected || !versionSnapshot ? "" : "上次核对 " + versionSnapshot.checked;
  try {
    versionParts(version ?? "");
    const count = rows.filter((row) => compatible(row.package)).length;
    summary.textContent = count
      ? count + " / " + rows.length + " 款插件可安装。启用前请核对权限。"
      : "暂不支持当前目录的插件，可先在线试用。";
    input.removeAttribute("aria-invalid");
  } catch {
    summary.textContent = selected
      ? "请填写完整版本号，如 0.5.4。"
      : "请填写「关于与更新」中的弹幕姬版本。";
    if (selected) input.setAttribute("aria-invalid", "true");
  }
  draw();
}
const icons = {
  跨台工具: ["mint", "m3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5"],
  互动游戏: [
    "peach",
    "M9 5h6a5 5 0 0 1 5 4l2 8a2.5 2.5 0 0 1-4 2l-3-3H9l-3 3a2.5 2.5 0 0 1-4-2l2-8a5 5 0 0 1 5-4ZM8 9v4m-2-2h4m6-1h.1M18 12h.1",
  ],
  直播助手: [
    "violet",
    "M20 14a4 4 0 0 1-4 4h-5l-5 4v-4a4 4 0 0 1-3-4V8a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4Zm-12-5h7m-7 4h4",
  ],
  设备联动: [
    "blue",
    "M4 6h7m4 0h5M4 12h3m4 0h9M4 18h9m4 0h3M11 4h4v4h-4zM7 10h4v4H7zM13 16h4v4h-4z",
  ],
  画面动效: [
    "rose",
    "M10 4c0 5 3 8 8 8-5 0-8 3-8 8 0-5-3-8-8-8 5 0 8-3 8-8ZM19 2v5m-2.5-2.5h5M19 16v5m-2.5-2.5h5",
  ],
};
const glyphs = {
  signals: "M3 12h4l3-8 4 16 3-8h4",
  votegrid: "M5 6v14m4-12h10M9 14h7M9 20h4",
  interpreter:
    "M2 5h12M8 2v3m3 0C10 11 7 14 3 16m2-8c1 3 3 5 6 7m1 6 5-12 5 12m-8-4h6",
  copilot:
    "M15 5l4 4M4 20l4.5-1 12-12a2 2 0 0 0 0-3l-.5-.5a2 2 0 0 0-3 0l-12 12L4 20ZM4 6h6M4 10h3m7 10h6",
  backers: "M5 3h14v18l-3-2-4 2-4-2-3 2V3ZM9 8h6m-6 5h4",
  checkin:
    "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18m-12 5 2 2 4-4",
  goal: "M3 9h18v4H3zM5 13v8h14v-8m-7-4v12m0-12C2 9 6 0 10 5l2 4c10 0 6-9 2-4z",
  questions: "M4 4h16v14H9l-5 4V4Zm5 5a3 3 0 1 1 4 2.8c-.5.2-1 .5-1 1.2m0 2v.1",
  focus: "M19 12a7 7 0 1 1-7-7m0-3v3m7 0-2 2m-5 1v5l3 2",
  draw: "M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 4h.2m7.8 0h.2m-4.2 4h.2M8 16h.2m7.8 0h.2",
  beacon:
    "M8 20l2-10h4l2 10M5 21h14M8 10V6l4-3 4 3v4H8ZM3 5l2 1m14 0 2-1M2 11l3-1m14 0 3 1",
  rally: "M4 20h16M6 16V8m6 8V4m6 12v-5",
  director: "M3 4h18v16H3zM3 10h18M8 10l4-6m2 6 4-6M3 10l4-6",
  avatar: "M3 10 5 4l4 3h6l4-3 2 6v3c0 4-3 7-9 7s-9-3-9-7zM8 12v1m8-1v1m-5 3h2",
  aurora: "M3 15c8 0 7-9 18-9M3 10c6 0 7-7 14-7M6 19c7 0 9-8 15-8",
  support: "M12 21 4 13C-1 7 7 1 12 7c5-6 13 0 8 6Z",
  qboard: "M4 3h16v18H4zM8 8h8m-8 4h8m-8 4h5",
};
function icon(cat: string, id: string) {
  const [kind, fallback] = hasKey(icons, cat) ? icons[cat] : icons.直播助手;
  const slug = id.split(".").at(-1) ?? "";
  const d = hasKey(glyphs, slug) ? glyphs[slug] : fallback;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return node("span", "symbol " + kind, svg);
}
let doc: Catalog,
  rows: Listing[] = [],
  category = "",
  scores: Map<string, Score> | undefined;
const badge = (name: string) =>
  node("span", "proof", node("i", "", "✓"), "@" + name);
const score = (p: SignedPackage) => {
  const r = scores?.get(p.id);
  return r
    ? "★ " + (r.sum / r.count).toFixed(1) + " · " + r.count + " 人"
    : scores
      ? "暂无评价"
      : "v" + p.version;
};
function draw() {
  const q = $("#search", HTMLInputElement).value.trim().toLowerCase();
  const only = $("#compatible-only", HTMLInputElement).checked;
  const list = rows.filter(
    ({ package: p, github, category: c, tags }) =>
      (!category || c === category) &&
      (!only || compatible(p)) &&
      matchesSearch(
        [
          p.name,
          p.description,
          p.id,
          p.author,
          github,
          "@" + github,
          c,
          ...tags,
        ].join(" "),
        q,
      ),
  );
  $("#count").textContent = String(list.length);
  const host = $("#cards");
  host.replaceChildren();
  for (const row of list) {
    const { package: p, category, github } = row;
    const name = button(p.name, "tile-link", () => detail(row));
    const first = node(
      "div",
      "tile-title",
      icon(category, p.id),
      node(
        "div",
        "",
        node("h3", "", name),
        node("small", "", category + " · " + score(p)),
      ),
    );
    const tile = node(
      "article",
      "tile",
      first,
      node("p", "", p.description),
      node(
        "div",
        "tile-foot",
        badge(github),
        link(
          compatible(p) ? "在线试用 ↗" : "试用 ↗",
          "debug.html#" + encodeURIComponent(p.id),
          "tile-try",
        ),
      ),
    );
    const actions = tile.querySelector("a");
    actions?.setAttribute("aria-label", "在线试用" + p.name);
    host.append(tile);
  }
  if (!list.length)
    host.append(
      node(
        "div",
        "empty",
        node("p", "", "没有找到符合这个条件的插件。"),
        button("显示全部", "soft", () => {
          $("#search", HTMLInputElement).value = "";
          $("#compatible-only", HTMLInputElement).checked = false;
          select("");
        }),
      ),
    );
}
function select(key: string) {
  category = key;
  for (const b of all(".filters button"))
    b.setAttribute("aria-pressed", String(b.dataset.group === key));
  draw();
}
function detail({ package: p, category, github, digest, tags }: Listing) {
  const dlg = $("#detail", HTMLDialogElement),
    body = $("#detail-body"),
    close = button("×", "close", () => dlg.close());
  close.setAttribute("aria-label", "关闭");
  const title = node("h2", "", p.name);
  title.id = "dialog-title";
  const reqs = node(
    "ul",
    "requirements",
    ...p.permissions.map((k) => node("li", "", grant[k] || k)),
  );
  const expected = node("p", "sub");
  expected.hidden = true;
  void exampleSummary(p.id, digest).then((text) => {
    if (text) {
      expected.textContent = "示例预期 · " + text;
      expected.hidden = false;
    }
  });
  const file = p.id + "-" + p.version + ".dhplugin";
  const download = button(
    "下载插件 ↓",
    compatible(p) ? "btn primary" : "btn",
    () => save(file, p),
  );
  const sample = localExample(p.id);
  const source = sample
    ? link("修改模板", "#play/" + sample, "btn")
    : p.id.startsWith("org.danmakuhime.")
      ? link("开发文档", "#guide", "btn")
      : link(
          "投稿资料",
          repo +
            "/tree/main/submissions/" +
            encodeURIComponent(p.id) +
            "/" +
            encodeURIComponent(p.version),
          "btn",
        );
  const draft = node("select", "");
  draft.setAttribute("aria-label", "给插件评分");
  draft.append(new Option("选择评分", ""));
  for (let i = 5; i > 0; i--) draft.append(new Option(i + " 星", String(i)));
  const write = button("到 GitHub 评价", "soft", () => {
    if (!draft.value) return;
    const url = new URL(repo + "/issues/new");
    url.searchParams.set("title", "[review] " + p.id + " " + draft.value);
    url.searchParams.set(
      "body",
      "使用场景和体验（请勿填写账号、密钥或观众信息）\n\n",
    );
    window.open(url.href, "_blank", "noopener,noreferrer");
  });
  write.disabled = true;
  draft.onchange = () => (write.disabled = !draft.value);
  body.replaceChildren(
    close,
    node(
      "div",
      "tile-title",
      icon(category, p.id),
      node("div", "", title, node("small", "", category + " · v" + p.version)),
    ),
    node("p", "", p.description),
    expected,
    node("div", "row", badge(github), node("small", "", "作者和包签名已核验")),
    node("div", "tags", ...tags.map((t) => node("span", "", t))),
    node("h3", "", compatible(p) ? "安装到弹幕姬" : "先在线试用"),
    hostInfo(p),
    node(
      "p",
      "",
      compatible(p)
        ? "下载后，在「偏好设置 → 管理与更新 → 扩展与诊断 → 安装本地插件」选择文件，核对权限后启用。"
        : "当前选择的客户端版本不匹配。在线试用无需安装，保存插件包后请等待兼容版本再安装。",
    ),
    node(
      "div",
      "row",
      link(
        "在线试用",
        "debug.html#" + encodeURIComponent(p.id),
        compatible(p) ? "btn" : "btn primary",
      ),
      download,
      source,
    ),
    node("h3", "", "声明权限 · " + p.permissions.length),
    reqs,
    node(
      "p",
      "sub",
      p.wasm
        ? "包含 WebAssembly 模块。在调试页核对来源后，可按次运行本机模拟。"
        : "声明式规则，权限由主播确认。",
    ),
    node(
      "details",
      "",
      node("summary", "", "核对来源与摘要"),
      node("small", "", "桌面包格式 " + p.api + " · 插件编号"),
      node("code", "", p.id),
      node("small", "", "发布公钥"),
      node("code", "", p.publisher.key),
      node("small", "", "规范化包 SHA-256"),
      node("code", "", digest),
    ),
    node("h3", "", "社区评价" + (scores ? " · " + score(p) : "")),
    node(
      "p",
      "sub",
      "选择星级后在 GitHub 确认公开提交。每个账号只计最近一次有效评价。",
    ),
    node(
      "div",
      "row",
      draft,
      write,
      link(
        "查看反馈 ↗",
        repo + "/issues?q=" + encodeURIComponent("is:issue " + p.id),
        "textlink",
      ),
    ),
  );
  dlg.showModal();
}
async function feedback() {
  const b = $("#ratings", HTMLButtonElement),
    note = $("#listing-note");
  b.disabled = true;
  message(note, "正在读取 GitHub 公开评价…");
  try {
    const list = await json<unknown[]>(issues);
    scores = ratings(doc, list);
    draw();
    message(
      note,
      "最近 " +
        Math.min(100, list.length) +
        " 条公开记录中，" +
        scores.size +
        " 个插件有有效评价。只统计每个账号最近一次有效评分，排除发布账号和机器人。",
    );
    b.textContent = "刷新评分";
  } catch {
    message(note, "暂时无法读取 GitHub 评价。可以继续下载和演练。", true);
  } finally {
    b.disabled = false;
  }
}
function demo() {
  const listing = rows.find((r) => r.package.id === "org.danmakuhime.votegrid");
  if (!listing || listing.package.wasm) {
    $(".stage").hidden = true;
    return;
  }
  const data = listing.package,
    keys = ["a", "b"],
    names = ["游戏实况", "深夜闲聊"];
  let votes: number[];
  function render() {
    const events = votes.map((v, i) => ({
      kind: "chat",
      content: names[v],
      viewer: "demo" + i,
      after: i,
    }));
    const { cards } = simulate(data, {
      settings: { a: names[0], b: names[1] },
      events,
    });
    $("#vote-results").replaceChildren(
      ...names.map((name, i) =>
        node(
          "div",
          "vote",
          node("span", "", name),
          meter(cards[i].value, Math.max(1, cards[0].value + cards[1].value)),
          node("b", "", cards[i].value + " 票"),
        ),
      ),
    );
    for (const b of all<HTMLButtonElement>("[data-vote]"))
      b.disabled = votes.length >= 50;
    $("#reset-vote").textContent =
      votes.length >= 50 ? "已满 50 票，重置" : "重置";
  }
  for (const b of all<HTMLButtonElement>("[data-vote]"))
    b.onclick = () => {
      if (votes.length < 50) {
        votes.push(keys.indexOf(b.dataset.vote ?? ""));
        render();
      }
    };
  $("#reset-vote", HTMLButtonElement).disabled = false;
  $("#reset-vote", HTMLButtonElement).onclick = () => {
    votes = [0, 1, 0, 0, 1, 0, 1, 0];
    render();
  };
  $("#reset-vote", HTMLButtonElement).click();
}
let loading: Promise<void> | undefined;
export function market() {
  loading ??= loadMarket();
  return loading;
}
async function loadMarket() {
  const status = $("#verified");
  try {
    const envelope = await json("market/catalog.json");
    doc = await verifyCatalog(envelope);
    rows = doc.items.map((i) => ({
      ...i,
      github:
        doc.publishers.find((p) => p.key === i.package.publisher.key)?.github ??
        i.package.author,
    }));
    status.textContent = "✓ 目录签名已验证";
    status.title = "目录 #" + doc.revision + " · " + doc.updated;
    const filters = $(".filters");
    for (const key of ["", ...new Set(rows.map((r) => r.category))]) {
      const b = button(key || "全部", "", () => select(key));
      b.dataset.group = key;
      filters.append(b);
    }
    versionSnapshot = await json<{ publicClient: ReleaseSnapshot }>(
      "sdk/capabilities.json",
    )
      .then((c) => c.publicClient)
      .catch(() => null);
    if (versionSnapshot)
      $("#client-version", HTMLInputElement).placeholder =
        versionSnapshot.version;
    $("#client-version", HTMLInputElement).oninput = updateClient;
    updateClient();
    const search = $("#search", HTMLInputElement);
    const only = $("#compatible-only", HTMLInputElement);
    only.disabled = false;
    only.onchange = draw;
    search.oninput = draw;
    for (const b of all<HTMLButtonElement>(".suggestions button")) {
      b.onclick = () => {
        search.value = b.textContent;
        only.checked = false;
        select("");
        $("#discover").focus({ preventScroll: true });
        $("#discover").scrollIntoView({ block: "nearest" });
      };
    }
    window.addEventListener("keydown", (event) => {
      if (
        $("#market").hidden ||
        $("#detail", HTMLDialogElement).open ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing
      )
        return;
      if (event.key === "/" && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        search.focus();
        search.select();
      }
    });
    $("#ratings", HTMLButtonElement).disabled = false;
    $("#ratings", HTMLButtonElement).onclick = feedback;
    $("#detail", HTMLDialogElement).onclick = (e) => {
      if (e.target === $("#detail", HTMLDialogElement))
        $("#detail", HTMLDialogElement).close();
    };
    select("");
  } catch {
    status.textContent = "目录尚未通过验证";
    $(".stage").hidden = true;
    message(
      $("#listing-note"),
      "未能验证目录，已停止提供单个插件下载。请检查网络并使用支持 Ed25519 的新版浏览器，也可在本机用 Node 校验目录。",
      true,
    );
    return;
  }
  demo();
}
