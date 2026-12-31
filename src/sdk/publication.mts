// Read-only status model shared by the website and the CLI. A merged pull
// request cannot grant trust. Only the verified directory can mark a release live.
import type { Catalog } from "./catalog.mjs";
import type { SignedPackage } from "./index.js";
import { isRecord, parseJson } from "./values.mjs";
import { verifyAuthor, verifyPackage, fingerprint } from "./catalog.mjs";
import { normalize } from "./contract.mjs";
import { compare, upgrade } from "./versions.mjs";
export const project = "libra-co/danmakuhime-plugins";
export const base = "repos/" + project;
export const web = "https://github.com/" + project;
export const stages = {
  review: "等待审核",
  changes: "需要修改",
  approved: "已通过审核，待合并",
  closed: "已关闭",
  pending: "已合并，待签发目录",
  published: "已上架",
  superseded: "已有更新版本",
  withdrawn: "已撤回",
  different: "同版本的包与目录不一致",
  removed: "已下架",
};
export type Stage = keyof typeof stages;
export interface PullSummary {
  state: string;
  merged?: boolean;
  head: { sha: string };
  user: { login: string };
  base: { ref: string; repo: { full_name: string } };
  changed_files: number;
}
export interface Review {
  user?: { login: string };
  author_association: string;
  state: string;
  commit_id?: string;
  body?: string;
}
type Decision = { stage: Stage; reason?: string; latest?: string };
type StatusInput = {
  pull: PullSummary;
  reviews: Review[];
  pkg: SignedPackage;
  digest: string;
  catalog: Catalog;
  author: string;
};
export type GitReader = (path: string) => unknown;
export interface RemoteChange {
  filename: string;
  sha: string;
  status: string;
}
export function isChange(value: unknown): value is RemoteChange {
  return (
    isRecord(value) &&
    typeof value.filename === "string" &&
    typeof value.sha === "string" &&
    typeof value.status === "string"
  );
}
function pullSummary(v: unknown): PullSummary {
  if (
    !isRecord(v) ||
    !isRecord(v.head) ||
    typeof v.head.sha !== "string" ||
    typeof v.state !== "string" ||
    !isRecord(v.base) ||
    v.base.ref !== "main" ||
    !isRecord(v.base.repo) ||
    v.base.repo.full_name !== project ||
    !isRecord(v.user) ||
    typeof v.user.login !== "string" ||
    typeof v.changed_files !== "number"
  )
    throw Error("请提供提交至本平台 main 的 PR");
  return {
    state: v.state,
    merged: v.merged === true,
    head: { sha: v.head.sha },
    base: { ref: "main", repo: { full_name: project } },
    user: { login: v.user.login },
    changed_files: v.changed_files,
  };
}
function reviewList(v: unknown): Review[] {
  if (!Array.isArray(v)) throw Error("无法读取审核意见");
  return v.map((r: unknown) => {
    if (
      !isRecord(r) ||
      typeof r.state !== "string" ||
      typeof r.author_association !== "string"
    )
      throw Error("评审记录格式不完整");
    return {
      state: r.state,
      author_association: r.author_association,
      commit_id: typeof r.commit_id === "string" ? r.commit_id : undefined,
      user:
        isRecord(r.user) && typeof r.user.login === "string"
          ? { login: r.user.login }
          : undefined,
      body: typeof r.body === "string" ? r.body : undefined,
    };
  });
}
export function githubName(value: unknown) {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(name))
    throw Error("请填写有效的 GitHub 账号名");
  return name;
}
export function prNumber(id: unknown) {
  const match =
    /^(?:#|https:\/\/github\.com\/libra-co\/danmakuhime-plugins\/pull\/)?([1-9]\d{0,8})\/?$/.exec(
      String(id).trim(),
    );
  if (!match) throw Error("请填写投稿 PR 编号或本平台的 PR 链接");
  return Number(match[1]);
}
export function versionPath(paths: string[]) {
  const found = paths.map((path) =>
    /^submissions\/([a-z0-9.-]+)\/([0-9A-Za-z.+-]+)\/(.+)$/.exec(path),
  );
  const [first] = found;
  if (
    !first ||
    !found.every((f) => f && f[1] === first[1] && f[2] === first[2]) ||
    found.filter((f) => f?.[3].endsWith(".dhplugin")).length !== 1
  )
    throw Error("这个 PR 不是单个插件版本的投稿。请检查编号。");
  return {
    id: first[1],
    version: first[2],
    folder: "submissions/" + first[1] + "/" + first[2] + "/",
  };
}

export async function inspectSigned(input: unknown) {
  const unsigned = normalize(input);
  const publisher = await verifyPackage(
    unsigned,
    isRecord(input) ? input.publisher : undefined,
  );
  const pkg: SignedPackage = { ...unsigned, publisher };
  return { pkg, digest: await fingerprint(pkg) };
}

export async function compareRelease(input: unknown, catalog: Catalog) {
  const { pkg, digest } = await inspectSigned(input);
  const current = catalog.items.find((i) => i.package.id === pkg.id);
  const publisher = catalog.publishers.find((p) => p.key === pkg.publisher.key);
  const revoked = catalog.revocations.find(
    (r) =>
      ({ id: pkg.id, digest, publisher: pkg.publisher.key })[r.kind] ===
      r.value,
  );
  if (revoked) throw Error("该包已被撤回。" + revoked.reason);
  if (publisher && publisher.name !== pkg.author)
    throw Error("作者名称与登记公钥不匹配");
  if (current && current.digest !== digest) upgrade(current.package, pkg);
  return {
    pkg,
    digest,
    current: current?.package.version,
    published: current?.digest === digest,
    account: publisher?.github,
    added: pkg.permissions.filter(
      (g) => !current?.package.permissions.includes(g),
    ),
    removed:
      current?.package.permissions.filter(
        (g) => !pkg.permissions.includes(g),
      ) || [],
  };
}

export function stageOf({
  pull,
  reviews,
  pkg,
  digest,
  catalog,
  author,
}: StatusInput): Decision {
  const history = new Map<string, Review>();
  for (const r of reviews)
    if (
      ["OWNER", "MEMBER", "COLLABORATOR"].includes(r.author_association) &&
      r.user?.login &&
      r.user.login.toLowerCase() !== author &&
      ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)
    )
      history.set(r.user.login.toLowerCase(), r);
  const decisions = [...history.values()];
  const revocation = catalog.revocations.find(
    (r) =>
      ({ id: pkg.id, digest, publisher: pkg.publisher.key })[r.kind] ===
      r.value,
  );
  if (revocation) return { stage: "withdrawn", reason: revocation.reason };
  const item = catalog.items.find((i) => i.package.id === pkg.id);
  const registered = catalog.publishers.find(
    (p) => p.key === pkg.publisher.key && p.github === author,
  );
  if (item?.digest === digest && registered) return { stage: "published" };
  if (item?.package.version === pkg.version) return { stage: "different" };
  if (item && compare(item.package.version, pkg.version) > 0)
    return { stage: "superseded", latest: item.package.version };
  if (pull.merged) return { stage: "pending" };
  if (pull.state === "closed") return { stage: "closed" };
  if (decisions.some((r) => r.state === "CHANGES_REQUESTED"))
    return { stage: "changes" };
  if (
    decisions.some(
      (r) => r.state === "APPROVED" && r.commit_id === pull.head.sha,
    )
  )
    return { stage: "approved" };
  return { stage: "review" };
}

export function decodeBlob(file: unknown): unknown {
  if (
    !isRecord(file) ||
    file.encoding !== "base64" ||
    typeof file.size !== "number" ||
    !Number.isInteger(file.size) ||
    file.size < 1 ||
    file.size > 786432 ||
    typeof file.content !== "string" ||
    file.content.length > 1100000
  )
    throw Error("文件不可读取或超出限制");
  const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), (c) =>
    c.charCodeAt(0),
  );
  if (bytes.length !== file.size) throw Error("GitHub 文件不完整，请重新查询");
  return parseJson(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function submissionStatus(
  get: GitReader,
  catalog: Catalog,
  id: unknown,
) {
  const number = prNumber(id),
    route = base + "/pulls/" + number;
  const pull = pullSummary(await get(route));
  const author = githubName(pull.user?.login || "");
  if (pull.changed_files > 100)
    throw Error("请在 GitHub 查看超过 100 个文件的投稿");
  const changes = await get(route + "/files?per_page=100");
  if (!Array.isArray(changes) || !changes.every(isChange))
    throw Error("文件列表正在变化，请刷新重试");
  const files: RemoteChange[] = changes;
  if (files.length !== pull.changed_files)
    throw Error("文件列表正在变化，请刷新重试");
  const {
    id: plugin,
    version,
    folder,
  } = versionPath(files.map((f) => f.filename));
  const file = files.find((f) => f.filename.endsWith(".dhplugin"));
  if (
    !file ||
    !/^[0-9a-f]{40}$/.test(file.sha) ||
    file.status === "removed" ||
    file.filename.slice(folder.length).includes("/")
  )
    throw Error("无法确认安装包");
  const input = decodeBlob(await get(base + "/git/blobs/" + file.sha));
  const { pkg, digest } = await inspectSigned(input);
  if (pkg.id !== plugin || pkg.version !== version)
    throw Error("插件目录与签名内容不一致");
  const proofFile = files.find((f) => f.filename === folder + "author.json");
  if (
    !proofFile ||
    !/^[0-9a-f]{40}$/.test(proofFile.sha) ||
    proofFile.status === "removed"
  )
    throw Error("投稿缺少发布者证明 author.json");
  const proof = await verifyAuthor(
    decodeBlob(await get(base + "/git/blobs/" + proofFile.sha)),
  );
  if (
    proof.github !== author ||
    proof.name !== pkg.author ||
    proof.key !== pkg.publisher.key
  )
    throw Error("投稿账号、作者证明和签名包不匹配，请检查原 PR");
  const registered = catalog.publishers.find(
    (p) => p.github === author || p.key === proof.key,
  );
  if (
    registered &&
    (registered.github !== author ||
      registered.key !== proof.key ||
      registered.name !== proof.name)
  )
    throw Error("当前登记资料与投稿不符，请核对原始发布者");
  const reviews = reviewList(await get(route + "/reviews?per_page=100"));
  if (reviews.length === 100) throw Error("请到 GitHub 确认完整评审记录");
  if (
    pull.state === "open" &&
    pullSummary(await get(route)).head.sha !== pull.head.sha
  )
    throw Error("投稿分支刚刚变化，请刷新以重新核对新版本");
  const recent = reviews
    .filter(
      (r) =>
        r.body &&
        r.user?.login?.toLowerCase() !== author &&
        ["OWNER", "MEMBER", "COLLABORATOR"].includes(r.author_association),
    )
    .at(-1);
  const state = stageOf({ pull, reviews, pkg, digest, catalog, author });
  return {
    number,
    author,
    id: plugin,
    name: pkg.name,
    version,
    requires: pkg.requires,
    digest,
    revision: catalog.revision,
    ...state,
    feedback: recent?.body?.slice(0, 1000) ?? "",
    url: web + "/pull/" + number,
  };
}

export function withdrawalLink(id: string, version: string, digest: string) {
  const url = new URL(web + "/issues/new");
  url.searchParams.set("title", "[撤回申请] " + id + " " + version);
  url.searchParams.set(
    "body",
    "插件编号 " +
      id +
      "\n版本 " +
      version +
      "\n内容摘要 " +
      digest +
      "\n\n申请范围（请说明仅下架或需要阻止该包继续运行）\n\n原因（请勿附密钥、凭据、个人数据或未公开的安全问题）\n",
  );
  return url.href;
}
