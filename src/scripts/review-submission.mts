// Run this copy from the trusted base tree. Incoming content is read as data
// from the exact Git objects, never imported, installed, built or executed.
import { assertArtifact } from "../sdk/version.mjs";
import { messageOf, parseJson } from "../sdk/values.mjs";
import { asScenario } from "../sdk/scenario.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { countCheckedEvents } from "../sdk/scenario.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const [folder, base, head, actor] = process.argv.slice(2);
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const git = (...args: string[]) =>
  execFileSync("git", ["--no-pager", "-C", folder, ...args], {
    maxBuffer: 3 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
function review(tmp: string) {
  assert(
    oid.test(base) && oid.test(head) && /^[A-Za-z0-9-]{1,39}$/.test(actor),
    "需要两个完整提交编号和实际 PR 作者",
  );
  const lines = git(
    "diff",
    "--no-renames",
    "--no-ext-diff",
    "--no-abbrev",
    "--raw",
    "-z",
    base,
    head,
    "--",
  )
    .toString("utf8")
    .split("\0");
  assert.equal(lines.pop(), "", "未获取完整差异");
  assert(
    lines.length > 0 && lines.length <= 512 && lines.length % 2 === 0,
    "每次仅提交一个新版本，最多 256 个文件",
  );
  let version,
    total = 0;
  for (let i = 0; i < lines.length; i += 2) {
    const [before, after, , hash, change] = lines[i].split(" ");
    assert(
      change === "A" &&
        before === ":000000" &&
        ["100644", "100755"].includes(after) &&
        oid.test(hash),
      "仅接受新建普通文件，禁止修改历史记录、链接和子模块",
    );
    const [prefix, id, tag, ...files] = lines[i + 1].split("/");
    assert(
      prefix === "submissions" &&
        /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(id) &&
        /^\d+\.\d+\.\d+[0-9A-Za-z.+-]*$/.test(tag) &&
        files.length > 0 &&
        files.every(
          (f) => f && ![".", ".."].includes(f) && !/[\\\p{Cc}\uFFFD]/u.test(f),
        ),
      "只接受 submissions/<插件 ID>/<版本>/ 内的文件",
    );
    const path = [prefix, id, tag].join("/");
    if (!version) {
      assert.equal(
        git("ls-tree", "-z", base, "--", path).length,
        0,
        "投稿目录已存在，请上调版本",
      );
      version = path;
    }
    assert.equal(version, path, "一个 PR 只能提交一个新版本");
    const size = Number(git("cat-file", "-s", hash).toString());
    total += size;
    assert(
      size <= 2 * 1024 * 1024 && total <= 12 * 1024 * 1024,
      "文件过大，请精简投稿材料",
    );
    const contents = git("cat-file", "blob", hash);
    assert.equal(contents.length, size);
    const target = join(tmp, path, ...files);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, contents, { flag: "wx", mode: 0o600 });
  }
  assert(version, "未找到投稿版本");
  const result = spawnSync(
    process.execPath,
    [
      join(root, "sdk/market.mjs"),
      "check-folder",
      actor,
      join(tmp, version),
      join(root, "market/catalog.json"),
    ],
    {
      cwd: root,
      env: {},
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 512 * 1024,
    },
  );
  if (result.status !== 0)
    throw Error(result.stderr?.split(/\r?\n/)[0] || "检查超时或未能完成");
  const digest = result.stdout.split(" ")[2];
  assert(oid.test(digest) && digest.length === 64, "缺少已核对的插件摘要");
  const packageDir = join(tmp, version);
  const file = readdirSync(packageDir).find((n) => n.endsWith(".dhplugin"));
  assert(file, "未找到签名安装包");
  const document = parseJson(readFileSync(join(packageDir, file), "utf8"));
  assertArtifact(document);
  const replay = asScenario(
    parseJson(readFileSync(join(packageDir, "replay.json"), "utf8")),
  );
  const checks = countCheckedEvents(replay.events);
  console.log(
    "材料通过 ·",
    document.wasm
      ? "行为待验，未执行模块"
      : checks
        ? "声明式行为通过"
        : "无业务断言，需补充验收",
    "·",
    checks,
    "条含断言",
  );
  console.log(
    "预检通过 ·",
    version,
    digest,
    "· 仍需人工核对账号、许可、权限与回放。",
  );
}
const tmp = mkdtempSync(join(tmpdir(), "dh-review-"));
try {
  review(tmp);
} catch (e) {
  // Keep annotations and multiline untrusted filenames out of Actions logs.
  const summary = messageOf(e)
    .replace(/[\p{Cc}]/gu, " ")
    .replaceAll("::", " ")
    .slice(0, 300);
  console.error("投稿预检未通过 · " + summary);
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
