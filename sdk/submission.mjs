// Never enumerate an author's home directory. Prepare a new version directory
// from named project files, then re-check the exact bytes that would be sent.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import assert from "node:assert/strict";
import { githubName } from "./publication.mjs";
import { verifyCatalog } from "./catalog.mjs";
import { normalize } from "./contract.mjs";
import { countCheckedEvents } from "./scenario.mjs";
import { selectorPath } from "./selector-file.mjs";
const sdk = dirname(fileURLToPath(import.meta.url));
export const bundled = () =>
  JSON.parse(readFileSync(join(sdk, "../market/catalog.json"), "utf8"));
const sum = (b) => createHash("sha256").update(b).digest("hex");
function tool(name, ...args) {
  const p = spawnSync(process.execPath, [join(sdk, name + ".mjs"), ...args], {
    encoding: "utf8",
    cwd: sdk,
  });
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error(p.stderr.trim() || "本机预检失败。");
  return p.stdout;
}
function read(file) {
  const stat = lstatSync(file);
  assert(
    stat.isFile() && stat.size <= 2 * 1024 * 1024,
    "只接受不超过 2 MiB 的普通文件",
  );
  const b = readFileSync(file);
  assert(b.length === stat.size, "文件正在变化，请重试");
  assert(
    !/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:github[_]pat_|gh[pousr]_)[A-Za-z0-9_]{24,}|(?:SESSDATA|bili_jct)=\S{6,}/.test(
      b.toString("utf8"),
    ),
    "投稿材料可能含密钥或凭据，请先清理",
  );
  return b;
}
const named = [
  "README.md",
  "LICENSE",
  "replay.json",
  "manifest.json",
  "selector.wasm",
  "author.json",
];
const sourceNames = [
  "selector.c",
  "selector.wat",
  "selector.rs",
  "build.sh",
  "selector.test.mjs",
  "check-replay.mjs",
];
function put(path, bytes) {
  writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
}
function temporary(callback) {
  const folder = mkdtempSync(join(tmpdir(), "dh-submit-"));
  try {
    return callback(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
export function snapshot(user, folder) {
  const account = githubName(user);
  const dir = resolve(folder);
  assert(lstatSync(dir).isDirectory(), "请选择投稿版本目录，不能使用符号链接");
  const files = readdirSync(dir)
    .sort()
    .map((name) => {
      assert(
        named.includes(name) ||
          sourceNames.includes(name) ||
          /^[a-z0-9.-]+\.dhplugin$/.test(name),
        "自动投稿不包含 " +
          name +
          "。请整理成独立版本目录，复杂源码项目可使用手工 PR。",
      );
      const bytes = read(join(dir, name));
      return { name, bytes, sha256: sum(bytes) };
    });
  const id = basename(dirname(dir)),
    version = basename(dir);
  assert(
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(id) &&
      /^\d+\.\d+\.\d+[0-9A-Za-z.+-]*$/.test(version),
    "需要 <插件编号>/<版本> 两层目录",
  );
  assert(
    files.filter((f) => f.name.endsWith(".dhplugin")).length === 1,
    "需要一个 .dhplugin 安装包",
  );
  const path = "submissions/" + id + "/" + version + "/";
  const fingerprint = sum(
    JSON.stringify([account, path, files.map((f) => [f.name, f.sha256])]),
  );
  return { account, id, version, path, files, fingerprint };
}
export function checked(snapshot, catalog) {
  return temporary((tmp) => {
    const dir = join(tmp, snapshot.id, snapshot.version);
    mkdirSync(dir, { recursive: true });
    for (const f of snapshot.files) {
      assert(sum(f.bytes) === f.sha256, "投稿内容发生变化，请重新预检");
      put(join(dir, f.name), f.bytes);
    }
    const prior = join(tmp, "catalog.json");
    put(prior, JSON.stringify(catalog));
    const result = tool("market", "check-folder", snapshot.account, dir, prior);
    const digest = result.split(" ")[2];
    assert(/^[a-f0-9]{64}$/.test(digest), "本机预检未返回安装包摘要");
    const file = snapshot.files.find((f) => f.name.endsWith(".dhplugin"));
    const replay = JSON.parse(
      snapshot.files.find((f) => f.name === "replay.json").bytes,
    );
    const checks = countCheckedEvents(
      Array.isArray(replay) ? replay : replay.events,
    );
    const requiresRun = !!JSON.parse(file.bytes).wasm;
    return {
      ...snapshot,
      digest,
      materials: "passed",
      behavior: requiresRun ? "manual" : checks ? "verified" : "no_assertions",
      checks,
    };
  });
}
export function plan(user, folder, catalog = bundled()) {
  return checked(snapshot(user, folder), catalog);
}

export function prepare(user, workspace, key, destination, withSource = false) {
  const account = githubName(user),
    root = resolve(workspace);
  assert(lstatSync(root).isDirectory(), "请选择项目目录");
  const body = JSON.parse(read(join(root, "manifest.json")));
  assert(!body.wasm && !body.publisher, "项目应包含未签名源清单");
  const { id, version, author } = normalize(body);
  for (const name of ["README.md", "LICENSE", "replay.json"]) {
    assert(
      existsSync(join(root, name)),
      "请先在项目里准备 " + name + "，列明授权和演练预期",
    );
  }
  const target = join(resolve(destination), id, version);
  assert(!existsSync(target), "目标版本目录已存在，请选择新目录，或上调版本");
  return temporary((tmp) => {
    const dir = join(tmp, id, version);
    mkdirSync(dir, { recursive: true });
    const selected = ["manifest.json", "README.md", "LICENSE", "replay.json"];
    const module = selectorPath(root);
    if (module) selected.push("selector.wasm");
    if (withSource)
      selected.push(
        ...sourceNames.filter((name) => existsSync(join(root, name))),
      );
    for (const name of selected) put(join(dir, name), read(join(root, name)));
    const pkg = join(dir, "plugin.dhplugin"),
      secret = resolve(key);
    tool("market", "prove", account, author, secret, join(dir, "author.json"));
    if (module)
      tool(
        "pack",
        "pack",
        join(dir, "manifest.json"),
        join(dir, "selector.wasm"),
        pkg,
        secret,
      );
    else tool("pack", "build", join(dir, "manifest.json"), pkg, secret);
    if (!module) tool("pack", "replay", pkg, join(dir, "replay.json"));
    const result = plan(account, dir);
    mkdirSync(dirname(target), { recursive: true });
    assert(
      !lstatSync(dirname(target)).isSymbolicLink(),
      "投稿目录不能使用符号链接",
    );
    mkdirSync(target);
    for (const f of result.files) put(join(target, f.name), f.bytes);
    return { target, ...result };
  });
}

export async function fresh(envelope) {
  const current = await verifyCatalog(envelope),
    local = await verifyCatalog(bundled());
  assert(
    current.revision >= local.revision &&
      (current.revision !== local.revision ||
        envelope.signature === bundled().signature),
    "远端目录过旧或同一版本内容不一致",
  );
  for (const prior of local.revocations)
    assert(
      current.revocations.some(
        (r) => r.kind === prior.kind && r.value === prior.value,
      ),
      "远端目录缺少撤回记录",
    );
  return current;
}
