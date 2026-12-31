import { matchesSearch } from "./sdk/discovery.mjs";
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
} from "./ui.mjs";
import { verifyCatalog, ratings, issues } from "./sdk/catalog.mjs";
import { simulate } from "./sdk/replay.mjs";

import { supportsPackage, versionParts } from "./sdk/versions.mjs";
let versionSnapshot;
function compatible(p) {
  const version = $("#client-version").value.trim() || versionSnapshot?.version;
  if (!version) return false;
  try {
    return supportsPackage(p, version);
  } catch {
    return false;
  }
}
function hostInfo(p) {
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
    version = $("#client-version").value.trim() || versionSnapshot?.version;
  const count = rows.filter((r) => compatible(r.package)).length;
  try {
    versionParts(version);
    summary.textContent =
      "版本 " +
      version +
      " 可安装 " +
      count +
      " / " +
      rows.length +
      " 个插件。" +
      (count
        ? "请在桌面端核对权限后启用。"
        : "当前版本无法安装，请先在线演练。");
  } catch {
    summary.textContent = version
      ? "请输入完整版本号，如 0.5.4。"
      : "请在弹幕姬「关于与更新」中查看版本。";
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
function icon(cat) {
  const [kind, d] = Object.hasOwn(icons, cat) ? icons[cat] : icons.直播助手;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return node("span", "symbol " + kind, svg);
}
let doc,
  rows = [],
  category = "",
  scores;
const badge = (name) => node("span", "proof", node("i", "", "✓"), "@" + name);
const score = (p) => {
  const r = scores?.get(p.id);
  return r
    ? "★ " + (r.sum / r.count).toFixed(1) + " · " + r.count + " 人"
    : scores
      ? "暂无评价"
      : "v" + p.version;
};
function draw() {
  const q = $("#search").value.trim().toLowerCase();
  const list = rows.filter(
    ({ package: p, github, category: c, tags }) =>
      (!category || c === category) &&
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
  $("#count").textContent = list.length;
  const host = $("#cards");
  host.replaceChildren();
  for (const row of list) {
    const { package: p, category, github } = row;
    const name = button(p.name, "tile-link", () => detail(row));
    const first = node(
      "div",
      "tile-title",
      icon(category),
      node(
        "div",
        "",
        node("h3", "", name),
        node("small", "", category + " · SDK v" + p.api),
      ),
    );
    const tile = node(
      "article",
      "tile",
      first,
      node("p", "", p.description),
      hostInfo(p),
      node(
        "div",
        "tile-foot",
        badge(github),
        node("small", "", score(p)),
        node("span", "tile-arrow", "查看 →"),
      ),
    );
    host.append(tile);
  }
  if (!list.length)
    host.append(
      node(
        "div",
        "empty",
        node("p", "", "没有找到符合这个条件的插件。"),
        button("显示全部", "soft", () => {
          $("#search").value = "";
          select("");
        }),
      ),
    );
}
function select(key) {
  category = key;
  for (const b of all(".filters button"))
    b.setAttribute("aria-pressed", String(b.dataset.group === key));
  draw();
}
function detail({ package: p, category, github, digest, tags }) {
  const dlg = $("#detail"),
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
      icon(category),
      node(
        "div",
        "",
        title,
        node("small", "", category + " · v" + p.version + " · SDK v" + p.api),
      ),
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
      node("small", "", "插件编号"),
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
  const b = $("#ratings"),
    note = $("#listing-note");
  b.disabled = true;
  message(note, "正在读取 GitHub 公开评价…");
  try {
    const list = await json(issues);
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
    names = keys.map(
      (id) => data.program.fields.find((f) => f.id === id).default,
    );
  let votes;
  function render() {
    const events = votes.map((v, i) => ({
      kind: "chat",
      content: names[v],
      viewer: "demo" + i,
      after: i,
    }));
    const { cards } = simulate(data, { events });
    $("#vote-results").replaceChildren(
      ...names.map((name, i) =>
        node(
          "div",
          "vote",
          node("span", "", name),
          meter(
            cards[i].value,
            Math.max(cards[0].goal, cards[0].value, cards[1].value),
          ),
          node("b", "", String(cards[i].value)),
        ),
      ),
    );
    for (const b of all("[data-vote]")) b.disabled = votes.length >= 50;
  }
  for (const b of all("[data-vote]"))
    b.onclick = () => {
      if (votes.length < 50) {
        votes.push(keys.indexOf(b.dataset.vote));
        render();
      }
    };
  $("#reset-vote").disabled = false;
  $("#reset-vote").onclick = () => {
    votes = [0, 1, 0, 0, 1, 0, 1, 0];
    render();
  };
  $("#reset-vote").click();
}
let loading;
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
      github: doc.publishers.find((p) => p.key === i.package.publisher.key)
        .github,
    }));
    status.textContent = "✓ 已验签 · " + doc.updated + " · #" + doc.revision;
    const filters = $(".filters");
    for (const key of ["", ...new Set(rows.map((r) => r.category))]) {
      const b = button(key || "全部", "", () => select(key));
      b.dataset.group = key;
      filters.append(b);
    }
    versionSnapshot = await json("sdk/capabilities.json")
      .then((c) => c.publicClient)
      .catch(() => null);
    if (versionSnapshot) {
      const any = rows.some((r) =>
        supportsPackage(r.package, versionSnapshot.version),
      );
      $("#client-title").textContent =
        "公开正式版 " +
        versionSnapshot.version +
        (any ? " · 请核对插件要求" : " 暂不支持本目录插件") +
        "（" +
        versionSnapshot.checked +
        " 核对）";
      $("#client-version").placeholder = versionSnapshot.version;
    }
    $("#client-version").oninput = updateClient;
    updateClient();
    $("#search").oninput = draw;
    $("#ratings").disabled = false;
    $("#ratings").onclick = feedback;
    $("#detail").onclick = (e) => {
      if (e.target === $("#detail")) $("#detail").close();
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
