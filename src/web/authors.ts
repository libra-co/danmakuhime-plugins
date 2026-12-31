import { $, node, grant, link, button, clientNote } from "./ui.js";
import type { Catalog, CatalogEnvelope } from "../sdk/catalog.mjs";
import { messageOf, isRecord } from "../sdk/values.mjs";
import type { Capability, ReleaseSnapshot } from "../sdk/index.js";
import { verifyCatalog } from "../sdk/catalog.mjs";
import {
  stages,
  web,
  project,
  githubName,
  prNumber,
  compareRelease,
  submissionStatus,
  withdrawalLink,
} from "../sdk/publication.mjs";

import { diagnose } from "../sdk/diagnose.mjs";
const status = $("#catalog-status"),
  picker = $("#package", HTMLInputElement),
  inspection = $("#inspection"),
  progress = $("#progress"),
  listings = $("#listings");
const locationOf = (n: number) => web + "/pull/" + n;
const gates = [
  $("#track button", HTMLButtonElement),
  $("#find button", HTMLButtonElement),
  picker,
];
let catalog: Catalog,
  revisionSignature: string,
  reading = 0,
  tracking = 0,
  lookingUp = 0;
function busy(text: string) {
  return node("p", "", text);
}
function error(area: HTMLElement, e: unknown) {
  area.replaceChildren(
    node("p", "error", messageOf(e) || "操作失败，请重试。"),
  );
}
async function read<T = unknown>(url: string): Promise<T> {
  const res = await fetch(url, {
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 403 || res.status === 429)
    throw Error("GitHub 暂时限制查询。请稍后再试，或在 GitHub 查看。");
  if (!res.ok)
    throw Error(
      res.status === 404
        ? "未找到公开记录，请核对编号或账号。"
        : "无法访问公开记录，HTTP " + res.status,
    );
  return res.json();
}
const api = (path: string) => read("https://api.github.com/" + path);
async function load() {
  $("#refresh", HTMLButtonElement).disabled = true;
  for (const input of gates) input.disabled = true;
  reading++;
  tracking++;
  lookingUp++;
  for (const area of [inspection, progress, listings]) area.replaceChildren();
  status.classList.remove("error");
  status.textContent = "正在核验市场目录…";
  try {
    const envelope = await read<CatalogEnvelope>("market/catalog.json");
    const next = await verifyCatalog(envelope);
    if (
      catalog &&
      (catalog.revision > next.revision ||
        (catalog.revision === next.revision &&
          revisionSignature !== envelope.signature) ||
        catalog.revocations.some(
          (r) =>
            !next.revocations.some(
              (n) => r.kind === n.kind && r.value === n.value,
            ),
        ))
    )
      throw Error("市场目录过旧或缺少已知撤回记录");
    catalog = next;
    revisionSignature = envelope.signature;
    status.textContent =
      "市场目录 #" +
      catalog.revision +
      " 已验证 · " +
      catalog.items.length +
      " 个插件";
    for (const input of gates) input.disabled = false;
    if (picker.files?.length) void inspect();
  } catch (e) {
    status.textContent = "无法验证市场目录。请刷新重试。" + messageOf(e);
    status.classList.add("error");
  } finally {
    $("#refresh", HTMLButtonElement).disabled = false;
  }
}
const grants = (items: Capability[]) =>
  items.map((id) => grant[id] || id).join("、") || "无";
async function inspect() {
  const file = picker.files?.[0],
    id = ++reading;
  if (!file) {
    inspection.replaceChildren();
    return;
  }
  inspection.replaceChildren(busy("正在核对签名…"));
  try {
    if (
      !file.name.toLowerCase().endsWith(".dhplugin") ||
      !file.size ||
      file.size > 786432
    )
      throw Error("请选择不超过 768 KiB 的 .dhplugin 文件。");
    const raw: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      ),
    );
    const { pkg, account, published, current, added, removed, digest } =
      await compareRelease(raw, catalog);
    const capabilities = await read<{
      host: string;
      publicClient?: ReleaseSnapshot;
    }>("sdk/capabilities.json");
    const check = await diagnose(raw, {
      host: capabilities.host,
      publicClient: capabilities.publicClient,
      previous:
        current && !published
          ? catalog.items.find((i) => i.package.id === pkg.id)?.package
          : undefined,
    });
    if (id !== reading) return;
    if (!check.ok) throw Error(check.code + " · " + check.message);
    inspection.replaceChildren(
      node(
        "div",
        "entry",
        node(
          "strong",
          "ok",
          published
            ? "已上架，内容一致"
            : current
              ? "签名有效 · 更新 " + current + " → " + pkg.version
              : "签名有效 · 首次投稿",
        ),
        node("b", "", pkg.name + " " + pkg.version),
        node("small", "", pkg.id + " · 需要弹幕姬 " + pkg.requires),
        clientNote(check.publicClient),
        node(
          "p",
          "",
          pkg.author +
            (account
              ? " · 登记账号 @" + account
              : " · 新公钥，投稿时会核对账号"),
        ),
        node(
          "p",
          "",
          published
            ? "使用权限 · " + grants(pkg.permissions)
            : (current ? "新增权限 · " : "申请权限 · ") + grants(added),
        ),
        removed.length ? node("p", "", "移除权限 · " + grants(removed)) : null,
        node(
          "small",
          "",
          "验收目标 " +
            check.host +
            " 预检通过 · " +
            (check.demo.status === "verified"
              ? "随包演练通过 · " +
                (check.demo.checks
                  ? check.demo.checks + " 条含断言"
                  : "尚未提供断言")
              : check.guest
                ? "材料通过，模块行为待验。来源可信后在本机运行 audit --allow-wasm"
                : "需另附演练文件"),
        ),
        check.upgrade
          ? node(
              "small",
              "",
              "兼容参数 " +
                check.upgrade.retained.length +
                " 项 · 旧值重置 " +
                check.upgrade.reset.length +
                " 项。实际房间数据由桌面端逐项预检。",
            )
          : null,
        node("small", "", "内容摘要 " + digest),
      ),
    );
  } catch (e) {
    if (id === reading)
      error(
        inspection,
        e instanceof SyntaxError
          ? Error("无法读取安装包，请用 SDK 重新打包。")
          : e,
      );
  }
}
function showResult(record: Awaited<ReturnType<typeof submissionStatus>>) {
  const hint = {
    changes: "请先查看评审意见，修改后更新原 PR。",
    pending: "投稿已合并。当前目录暂未收录此包，请向维护者确认签发或下架状态。",
    different: "同版本内容有差异，请不要覆盖已有版本。",
    superseded: "市场最新版本 " + record.latest,
    approved: "维护者已对当前提交给出通过意见，合并和签发进度请以仓库为准。",
    closed: "此投稿已关闭，请查看讨论后决定是否重新提交。",
    review: "等待维护者核对投稿。可在 GitHub 参与讨论。",
    published: "签名内容和登记账号均与市场目录一致。",
    withdrawn: record.reason,
    removed: "该插件已下架。",
  };
  progress.replaceChildren(
    node(
      "div",
      "entry",
      node(
        "strong",
        record.stage === "published" ? "ok" : "",
        stages[record.stage] + " · 目录 #" + record.revision,
      ),
      node(
        "b",
        "",
        record.name + " " + record.version + " · @" + record.author,
      ),
      node("p", "", hint[record.stage]),
      record.feedback ? node("blockquote", "", record.feedback) : null,
      record.stage === "changes"
        ? link("如何修订当前投稿", "#revise", "textlink")
        : null,
      link(
        "查看 PR #" + record.number + " 的完整讨论 ↗",
        record.url,
        "textlink",
      ),
    ),
  );
}
async function track() {
  const id = ++tracking;
  const raw = $("#pr", HTMLInputElement).value;
  progress.replaceChildren(busy("正在核对投稿文件和评审记录…"));
  try {
    const result = await submissionStatus(api, catalog, raw);
    if (id === tracking) showResult(result);
  } catch (e) {
    if (id === tracking) error(progress, e);
  }
}
async function find() {
  const id = ++lookingUp;
  listings.replaceChildren();
  try {
    const name = githubName($("#account", HTMLInputElement).value);
    const keys = catalog.publishers
      .filter((p) => p.github === name)
      .map((p) => p.key);
    const mine = catalog.items.filter((i) =>
      keys.includes(i.package.publisher.key),
    );
    listings.append(
      node("h3", "", "@" + name + " · 已上架 " + mine.length + " 个"),
    );
    for (const { package: p, digest } of mine) {
      listings.append(
        node(
          "div",
          "author-item",
          node(
            "div",
            "",
            node("b", "", p.name + " " + p.version),
            node("small", "", p.id + " · " + p.requires),
          ),
          node(
            "div",
            "row",
            link("准备更新", "#revise", "textlink"),
            link(
              "起草撤回申请 ↗",
              withdrawalLink(p.id, p.version, digest),
              "textlink",
            ),
          ),
        ),
      );
    }
    if (!mine.length)
      listings.append(
        node(
          "p",
          "",
          "这个账号在当前目录中没有已上架的插件。首次投稿可在下方查看审核进度。",
        ),
      );
    const section = node("div", "", busy("正在查询公开 PR…"));
    listings.append(
      node("h3", "", "最近的公开 PR · 含文档和工具贡献"),
      section,
    );
    const query = "repo:" + project + " is:pr author:" + name;
    try {
      const response = await api(
        "search/issues?q=" +
          encodeURIComponent(query) +
          "&sort=updated&per_page=30",
      );
      if (lookingUp !== id) return;
      if (!isRecord(response) || !Array.isArray(response.items))
        throw Error("无法读取公开 PR");
      const items: unknown[] = response.items;
      section.replaceChildren();
      if (!items.length) section.append(node("p", "", "没有找到公开 PR。"));
      for (const entry of items) {
        if (!isRecord(entry) || typeof entry.title !== "string") continue;
        const n = prNumber(entry.number);
        section.append(
          node(
            "div",
            "pr-line",
            link("#" + n + " " + entry.title, locationOf(n), "textlink"),
            button("核对投稿", "soft", () => {
              $("#pr", HTMLInputElement).value = String(n);
              $("#pr", HTMLInputElement).focus();
              void track();
            }),
          ),
        );
      }
    } catch (e) {
      if (lookingUp === id) error(section, e);
    }
    if (lookingUp === id)
      section.append(
        link(
          "在 GitHub 查看全部 PR ↗",
          web + "/pulls?q=" + encodeURIComponent(query),
          "textlink",
        ),
      );
  } catch (e) {
    if (lookingUp === id) error(listings, e);
  }
}
$("#refresh", HTMLButtonElement).onclick = load;
picker.onchange = inspect;
$("#track", HTMLFormElement).onsubmit = (e) => {
  e.preventDefault();
  if (!gates[0].disabled) void track();
};
$("#find", HTMLFormElement).onsubmit = (e) => {
  e.preventDefault();
  if (!gates[1].disabled) void find();
};
$("#pr", HTMLInputElement).oninput = () => {
  tracking++;
  progress.replaceChildren();
};
$("#account", HTMLInputElement).oninput = () => {
  lookingUp++;
  listings.replaceChildren();
};
void load();
