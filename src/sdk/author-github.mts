// All write paths are restricted to this public project and the submitting
// account's verified fork. GitHub CLI owns authentication and credentials.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { base, web, project, prNumber, githubName } from "./publication.mjs";
import { isRecord, parseJson } from "./values.mjs";
import { isChange, type RemoteChange } from "./publication.mjs";
import type { Snapshot, SubmissionPlan } from "./submission.mjs";
import { assertEnvelope } from "./catalog.mjs";
import { checked, fresh } from "./submission.mjs";

export interface SubmitOptions {
  confirm?: string;
  fork?: boolean;
  revise?: number | string;
}
export type GitRequest = (
  path: string,
  method?: "GET" | "POST" | "PATCH",
  body?: unknown,
  raw?: boolean,
) => unknown;
export function field(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    if (!isRecord(value)) return undefined;
    value = value[key];
  }
  return value;
}
export function github(
  path: string,
  method = "GET",
  body?: unknown,
  raw = false,
): unknown {
  const args = ["api", "--hostname", "github.com", "--method", method, path];
  if (raw) args.push("--header", "Accept: application/vnd.github.raw+json");
  if (body !== undefined) args.push("--input", "-");
  const result = spawnSync("gh", args, {
    input: body === undefined ? undefined : JSON.stringify(body),
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: 60000,
    env: {
      ...process.env,
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
    },
  });
  if (result.error && "code" in result.error && result.error.code === "ENOENT")
    throw Error(
      "请安装 GitHub CLI 并使用 gh auth login 登录。离线预检不需要登录。",
    );
  if (result.status !== 0) {
    const code = Number(/HTTP (\d+)/.exec(result.stderr || "")?.[1]);
    const messages: Record<number, string> = {
      401: "请用 gh auth login 登录正确账号",
      403: "当前账号无权限或请求过于频繁",
      404: "未找到仓库、分支或投稿",
      422: "提交内容或分支状态已变化，请核对已有 PR",
    };
    const message = messages[code] || "请求中断，请先查询 GitHub 再重试";
    throw Object.assign(Error("GitHub · " + message), { status: code });
  }
  return parseJson(result.stdout);
}
async function optional(request: GitRequest, path: string) {
  try {
    return await request(path);
  } catch (e) {
    if (field(e, "status") === 404) return null;
    throw e;
  }
}
export async function currentCatalog(request: GitRequest, sha = "main") {
  const envelope = await request(
    base + "/contents/market/catalog.json?ref=" + sha,
    "GET",
    undefined,
    true,
  );
  assertEnvelope(envelope);
  await fresh(envelope);
  return envelope;
}

export const branchName = (p: Pick<Snapshot, "path">) =>
  "plugin-" + createHash("sha256").update(p.path).digest("hex").slice(0, 24);
function sha(value: unknown) {
  assert(
    typeof value === "string" && /^[0-9a-f]{40}$/.test(value),
    "GitHub 返回的版本信息不完整",
  );
  return value;
}
async function getFork(request: GitRequest, author: string, create: boolean) {
  if (author === project.split("/")[0]) return base;
  const route = "repos/" + author + "/danmakuhime-plugins";
  let repo = await optional(request, route);
  if (!repo && create) {
    await request(base + "/forks", "POST", { default_branch_only: true });
    repo = await optional(request, route);
    if (!repo)
      throw Error(
        "正在创建个人 fork，请等待 GitHub 准备完毕后重新执行相同命令",
      );
  }
  assert(repo, "请先在 GitHub 创建该项目的个人 fork，或确认后加 --fork");
  assert(
    isRecord(repo) &&
      String(field(repo, "owner", "login")).toLowerCase() === author &&
      repo.fork === true &&
      !repo.private &&
      [
        field(repo, "parent", "full_name"),
        field(repo, "source", "full_name"),
      ].includes(project),
    "同名仓库不是该作者的公开平台 fork，已停止",
  );
  return route;
}

function validateHead(
  pull: unknown,
  account: string,
  repo: string,
  branch: string,
) {
  assert(
    isRecord(pull) &&
      pull.state === "open" &&
      !pull.merged &&
      String(field(pull, "user", "login")).toLowerCase() === account &&
      field(pull, "base", "ref") === "main" &&
      field(pull, "base", "repo", "full_name") === project &&
      String(field(pull, "head", "repo", "full_name")).toLowerCase() ===
        repo.slice(6) &&
      field(pull, "head", "ref") === branch,
    "已有 PR 与提交账号、仓库或分支不符",
  );
}
async function checkedBranch(
  request: GitRequest,
  repo: string,
  tip: string,
  p: SubmissionPlan,
) {
  const diff = await request(
    repo + "/compare/" + project.split("/")[0] + ":main..." + tip,
  );
  assert(
    isRecord(diff) &&
      Array.isArray(diff.files) &&
      diff.files.length > 0 &&
      diff.files.length < 100 &&
      diff.files.every(
        (f: unknown) =>
          isChange(f) &&
          f.status === "added" &&
          f.filename.startsWith(p.path) &&
          !f.filename.slice(p.path.length).includes("/"),
      ),
    "投稿分支存在无关改动。请在 GitHub 上人工核对。",
  );
  const files: RemoteChange[] = diff.files;
  if (files.length !== p.files.length) return { same: false, files };
  for (const entry of files) {
    const local = p.files.find((f) => p.path + f.name === entry.filename);
    if (!local) return { same: false, files };
    const remote = await request(repo + "/git/blobs/" + sha(entry.sha));
    if (
      !isRecord(remote) ||
      typeof remote.content !== "string" ||
      remote.encoding !== "base64" ||
      !local.bytes.equals(Buffer.from(remote.content, "base64"))
    )
      return { same: false, files };
  }
  return { same: true, files };
}

// Transport injection keeps tests offline. The CLI takes a new snapshot and
// requires confirmation for those exact bytes on every publish or revision.
export async function submit(
  snapshot: Snapshot,
  { confirm, fork = false, revise }: SubmitOptions = {},
  request: GitRequest = github,
) {
  assert(
    confirm === snapshot.fingerprint,
    "请先用 plan 核对完整文件清单和确认摘要",
  );
  const account = githubName(field(await request("user"), "login"));
  assert.equal(account, snapshot.account, "当前 gh 账号与投稿证明不一致");
  const main = field(await request(base + "/branches/main"), "commit");
  const mainSHA = sha(field(main, "sha"));
  const current = await currentCatalog(request, mainSHA);
  const p = checked(snapshot, current);
  // Signed catalogue publication can lag a merged submission. Never replace
  // an existing version folder, including a version removed from the market.
  const exists = await optional(
    request,
    base + "/contents/" + p.path.slice(0, -1) + "?ref=" + mainSHA,
  );
  assert(!exists, "该投稿目录已合并。请查询原 PR 进度，发布更新时需提升版本。");
  const branch = branchName(p),
    repo = await getFork(request, account, fork);
  const pulls = await request(
    base +
      "/pulls?state=all&base=main&head=" +
      encodeURIComponent(account + ":" + branch),
  );
  assert(
    Array.isArray(pulls) && pulls.length <= 1,
    "发现多个同分支 PR，请先人工核对",
  );
  if (pulls[0]?.state === "closed")
    throw Error(
      "该版本的投稿已关闭，请先查看 PR #" + pulls[0].number + " 的结果",
    );
  const pr: unknown = pulls[0];
  if (pr) validateHead(pr, account, repo, branch);
  if (revise !== undefined)
    assert(
      pr && field(pr, "number") === prNumber(revise),
      "仅能修订本账号同一版本的待审核 PR",
    );
  const ref = await optional(request, repo + "/git/ref/heads/" + branch);
  let parent = mainSHA,
    treeBase = sha(field(main, "commit", "tree", "sha")),
    same = false;
  if (pr)
    assert(
      ref && sha(field(ref, "object", "sha")) === field(pr, "head", "sha"),
      "PR 分支刚刚改变，请刷新重试",
    );
  if (ref) {
    parent = sha(field(ref, "object", "sha"));
    const previous = await checkedBranch(request, repo, parent, p);
    same = previous.same;
    if (!same) {
      assert(
        pr && revise,
        "已有不同内容，请检查原 PR 后用 --revise PR编号 明确修订",
      );
      assert(
        previous.files.every((f) =>
          p.files.some((item) => p.path + item.name === f.filename),
        ),
        "自动修订不能删除先前提交的文件，请手工处理",
      );
      treeBase = sha(
        field(await request(repo + "/git/commits/" + parent), "tree", "sha"),
      );
    }
  }
  if (!same) {
    const tree = [];
    for (const f of p.files) {
      const b = await request(repo + "/git/blobs", "POST", {
        encoding: "base64",
        content: f.bytes.toString("base64"),
      });
      tree.push({
        path: p.path + f.name,
        type: "blob",
        mode: "100644",
        sha: sha(field(b, "sha")),
      });
    }
    const root = await request(repo + "/git/trees", "POST", {
      base_tree: treeBase,
      tree,
    });
    const commit = await request(repo + "/git/commits", "POST", {
      tree: sha(field(root, "sha")),
      parents: [parent],
      message:
        "feat(plugin): " +
        (pr ? "修订" : "投稿") +
        " " +
        p.id +
        " " +
        p.version,
    });
    const head = sha(field(commit, "sha"));
    if (ref)
      await request(repo + "/git/refs/heads/" + branch, "PATCH", {
        sha: head,
        force: false,
      });
    else
      await request(repo + "/git/refs", "POST", {
        ref: "refs/heads/" + branch,
        sha: head,
      });
  }
  const result =
    pr ??
    (await request(base + "/pulls", "POST", {
      title: "[投稿] " + p.id + " " + p.version,
      head: account + ":" + branch,
      base: "main",
      draft: false,
      body: [
        "投稿目录 `" + p.path + "`",
        "许可、权限、兼容性与预期结果见目录中的 LICENSE 和 README.md。",
        "签名包摘要 `" + p.digest + "`",
        "请核对提交账号、分发授权和演练结果后再签发市场目录。",
      ].join("\n\n"),
    }));
  return {
    number: prNumber(field(result, "number")),
    url: web + "/pull/" + prNumber(field(result, "number")),
    reused: same,
  };
}
