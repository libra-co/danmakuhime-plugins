// Tools for the signed, reviewable community catalogue. No packages are executed.
import { readFileSync, writeFileSync, readdirSync, lstatSync } from "node:fs";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from "node:crypto";
import { resolve, dirname, basename } from "node:path";
import assert from "node:assert/strict";
import { simulate } from "./replay.mjs";
import { asScenario } from "./scenario.mjs";
import { toWire } from "./version.mjs";
import { canonical, normalize } from "./contract.mjs";
import { upgrade, supportsPackage } from "./versions.mjs";

import type { Catalog, Identity } from "./catalog.mjs";
import type { SignedPackage } from "./index.js";
import type { KeyObject } from "node:crypto";
import { isRecord, parseJson, messageOf } from "./values.mjs";
import { ROOT, prefix, certificate, assertEnvelope } from "./catalog.mjs";
const [op, ...args] = process.argv.slice(2);
const read = (file: string | URL) => parseJson(readFileSync(file, "utf8"));
function readIdentity(file: string): Identity {
  const p = read(file);
  assert(
    isRecord(p) &&
      typeof p.github === "string" &&
      typeof p.name === "string" &&
      typeof p.key === "string" &&
      typeof p.proof === "string" &&
      Object.keys(p).length === 4,
    "发布者证明格式无效",
  );
  return { github: p.github, name: p.name, key: p.key, proof: p.proof };
}
function registry(raw: unknown) {
  assert(
    isRecord(raw) &&
      Array.isArray(raw.items) &&
      Array.isArray(raw.publishers) &&
      Array.isArray(raw.revocations),
    "目录结构无效",
  );
  return raw as Omit<Catalog, "items"> & {
    items: { file: string; category: string; tags: string[] }[];
  };
}
const create = (file: string, body: unknown) =>
  writeFileSync(file, JSON.stringify(body, null, 2) + "\n", { flag: "wx" });
const hex = (k: unknown, n: number): k is string =>
  typeof k === "string" && k.length === n && /^[a-f0-9]+$/.test(k);
function identity(p: Omit<Identity, "proof">) {
  assert(
    /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(p.github) &&
      typeof p.name === "string" &&
      p.name.trim() &&
      p.name.length <= 60 &&
      !/\p{Cc}/u.test(p.name) &&
      hex(p.key, 64),
    "发布者资料无效",
  );
  return Buffer.from(
    certificate +
      JSON.stringify({ github: p.github, name: p.name, key: p.key }),
  );
}
function pub(key: KeyObject) {
  assert.equal(key.asymmetricKeyType, "ed25519");
  const { x } = createPublicKey(key).export({ format: "jwk" });
  assert(x, "缺少发布者公钥");
  return Buffer.from(x, "base64url").toString("hex");
}
function signed(key: unknown, message: Buffer, signature: unknown) {
  assert(hex(key, 64) && hex(signature, 128), "签名字段无效");
  const k = createPublicKey({
    key: {
      kty: "OKP",
      crv: "Ed25519",
      x: Buffer.from(key, "hex").toString("base64url"),
    },
    format: "jwk",
  });
  assert(verify(null, message, k, Buffer.from(signature, "hex")), "签名不匹配");
}
function inspect(input: unknown) {
  const unsigned = normalize(input);
  assert(
    isRecord(input) &&
      isRecord(input.publisher) &&
      Object.keys(input.publisher).length === 2,
    "签名字段不完整",
  );
  const { key, signature } = input.publisher;
  assert(hex(key, 64) && hex(signature, 128), "签名字段无效");
  signed(
    key,
    Buffer.from(
      "DanmakuHime Extension v" +
        unsigned.api +
        "\n" +
        JSON.stringify(unsigned),
    ),
    signature,
  );
  const pkg: SignedPackage = { ...unsigned, publisher: { key, signature } };
  assert(Buffer.byteLength(JSON.stringify(pkg, null, 2)) <= 786432, "插件过大");
  return {
    pkg,
    digest: createHash("sha256").update(JSON.stringify(pkg)).digest("hex"),
  };
}
function check(doc: Catalog) {
  assert(
    Number.isSafeInteger(doc.revision) &&
      doc.revision > 0 &&
      /^\d{4}-\d\d-\d\d$/.test(doc.updated),
  );
  assert(
    doc.items.length <= 256 &&
      doc.publishers.length <= 128 &&
      doc.revocations.length <= 1024,
  );
  const keys = new Set(),
    handles = new Set(),
    ids = new Set();
  for (const p of doc.publishers) {
    signed(p.key, identity(p), p.proof);
    assert(!keys.has(p.key) && !handles.has(p.github), "重复的发布者");
    keys.add(p.key);
    handles.add(p.github);
  }
  for (const r of doc.revocations) {
    assert(
      ["publisher", "digest", "id"].includes(r.kind) &&
        typeof r.reason === "string" &&
        r.reason.trim() &&
        r.reason.length <= 240,
      "撤销记录无效",
    );
    assert(
      r.kind === "id"
        ? /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(r.value)
        : hex(r.value, 64),
    );
  }
  for (const item of doc.items) {
    const { pkg, digest } = inspect(item.package);
    assert(!ids.has(pkg.id) && digest === item.digest, "重复 ID 或摘要错误");
    ids.add(pkg.id);
    const publisher = doc.publishers.find((p) => p.key === pkg.publisher.key);
    assert(publisher && publisher.name === pkg.author, "作者公钥与登记不一致");
    assert(
      !doc.revocations.some(
        (r) =>
          ({ publisher: pkg.publisher.key, digest, id: pkg.id })[r.kind] ===
          r.value,
      ),
      "目录仍然包含被撤销的包",
    );
    assert(
      typeof item.category === "string" &&
        item.category.trim() &&
        item.category.length <= 24 &&
        Array.isArray(item.tags) &&
        item.tags.length <= 8 &&
        item.tags.every(
          (t) => typeof t === "string" && t.trim() && t.length <= 24,
        ),
    );
  }
}
function verifyDoc(envelope: unknown) {
  assertEnvelope(envelope);
  signed(
    ROOT,
    Buffer.from(prefix + JSON.stringify(canonical(envelope.catalog))),
    envelope.signature,
  );
  const doc = envelope.catalog;
  check(doc);
  return doc;
}
const help = [
  "node sdk/market.mjs <命令> ...",
  "  prove <GitHub> <作者> <私钥> <新证明.json>",
  "  verify-author <证明.json>",
  "  check-submission <GitHub> <证明.json> <插件.dhplugin> <已签名目录>",
  "  check-folder <GitHub> <投稿目录> <已签名目录>",
  "  verify <已签名目录>",
  "  sign <清单> <目录私钥> <新目录> [旧目录]",
].join("\n");
function inspectFolder(folder: string) {
  const files: string[] = [];
  function walk(dir: string, depth: number) {
    assert(depth < 12, "投稿目录层级过深");
    for (const name of readdirSync(dir)) {
      const path = resolve(dir, name),
        entry = lstatSync(path);
      assert(!entry.isSymbolicLink(), "投稿不接受符号链接");
      assert(
        !/^(\.env($|\.)|\.git$|node_modules$|target$)|\.(pem|key|p8|p12|mobileprovision|log)$/i.test(
          name,
        ),
        "请移除敏感文件或临时构建目录 · " + name,
      );
      if (entry.isDirectory()) walk(path, depth + 1);
      else {
        assert(
          entry.isFile() && entry.size <= 2 * 1024 * 1024,
          "请检查文件类型与大小 · " + name,
        );
        assert(files.length < 256, "请精简提交文件");
        assert(
          !/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(
            readFileSync(path, "utf8"),
          ),
          "投稿中可能含私钥，请移除 · " + name,
        );
        files.push(path);
      }
    }
  }
  const root = resolve(folder);
  assert(lstatSync(root).isDirectory(), "请选择投稿目录");
  walk(root, 0);
  const required = (name: string) => {
    const p = resolve(root, name);
    assert(
      files.includes(p) && readFileSync(p, "utf8").trim(),
      "缺少或空白的 " + name,
    );
    return p;
  };
  required("README.md");
  required("LICENSE");
  const proof = required("author.json"),
    fixture = read(required("replay.json"));
  const packages = files.filter((f) => f.endsWith(".dhplugin"));
  assert(
    packages.length === 1 && dirname(packages[0]) === root,
    "每份投稿请在版本目录放 1 个 .dhplugin",
  );
  const pkg = normalize(read(packages[0]));
  const manifestFile = resolve(root, "manifest.json"),
    selector = resolve(root, "selector.wasm");
  if (files.includes(manifestFile)) {
    const src = read(manifestFile);
    assert(
      isRecord(src) && !src.publisher && !src.wasm,
      "请附未打包的 manifest.json",
    );
    assert.deepEqual(
      normalize({ ...toWire(src), wasm: pkg.wasm }),
      normalize(pkg),
      "源清单与投稿包不一致",
    );
  }
  if (files.includes(selector)) {
    assert(
      pkg.wasm &&
        readFileSync(selector).equals(Buffer.from(pkg.wasm, "base64")),
      "selector.wasm 没有打入插件包或内容不一致，请用 pack 重建",
    );
  }
  assert(
    pkg.id === basename(dirname(root)) && pkg.version === basename(root),
    "投稿目录名需要与插件 ID 和版本一致",
  );
  try {
    const scenario = asScenario(fixture);
    if (pkg.program?.demo)
      assert.deepEqual(
        pkg.program.demo,
        scenario,
        "随包演练需要与 replay.json 相同",
      );
    if (!pkg.wasm) simulate(normalize(pkg), scenario);
  } catch (e) {
    throw Error("请检查 replay.json · " + messageOf(e));
  }
  return [proof, packages[0]];
}
function main() {
  if (op === "--help" || op === "help") {
    console.log(help);
    return;
  }
  if (op === "prove" && args.length === 4) {
    const [github, name, secret, output] = args;
    const k = createPrivateKey(readFileSync(secret));
    const p = { github: github.toLowerCase(), name, key: pub(k) };
    const proof = sign(null, identity(p), k).toString("hex");
    create(output, { ...p, proof });
  } else if (op === "verify-author" && args.length === 1) {
    const p = readIdentity(args[0]);
    signed(p.key, identity(p), p.proof);
    console.log(p.github, p.name, p.key);
  } else if (
    (op === "check-submission" && args.length === 4) ||
    (op === "check-folder" && args.length === 3)
  ) {
    const [account, identityFile, packageFile, previous] =
      op === "check-folder"
        ? [args[0], ...inspectFolder(args[1]), args[2]]
        : args;
    assert(
      lstatSync(packageFile).size <= 768 * 1024,
      "安装包实际文件超过 768 KiB",
    );

    const p = readIdentity(identityFile);
    signed(p.key, identity(p), p.proof);
    assert.equal(
      p.github,
      account.toLowerCase(),
      "请与实际的 GitHub 提交账号核对",
    );
    const { pkg, digest } = inspect(read(packageFile));
    const caps = read(new URL("./capabilities.json", import.meta.url));
    assert(isRecord(caps) && typeof caps.host === "string", "缺少验收版本");
    const target = caps.host;
    assert(
      supportsPackage(pkg, target),
      "本目录投稿目标版本 " + target + " 不满足 " + pkg.requires,
    );
    if (pkg.program?.demo && !pkg.wasm) simulate(pkg, pkg.program.demo);
    assert(
      p.key === pkg.publisher.key && p.name === pkg.author,
      "作者名称或公钥与提交的插件不一致",
    );
    const doc = verifyDoc(read(previous));
    const registered = doc.publishers.find(
      (v) => v.key === p.key || v.github === p.github,
    );
    if (registered)
      assert.deepEqual(
        registered,
        p,
        "与现有作者登记不一致。已有登记的账号须沿用原发布密钥。",
      );
    const prior = doc.items.find((item) => item.package.id === pkg.id);
    if (prior) upgrade(prior.package, pkg);
    if (!registered) doc.publishers.push(p);
    doc.items = doc.items.filter((item) => item.package.id !== pkg.id);
    doc.items.push({ category: "待审核", tags: [], package: pkg, digest });
    check(doc);
    console.log(
      pkg.id,
      pkg.version,
      digest,
      "· 身份声明与安装包一致，材料通过。",
      pkg.wasm
        ? "行为待验 · 可信来源请在隔离环境运行 audit --allow-wasm"
        : op === "check-folder"
          ? "已执行声明式演练，仍需核对断言覆盖"
          : "行为待验 · 请另行确认演练文件",
      "请人工核对账号、权限和分发授权。",
    );
  } else if (op === "verify" && args.length === 1) {
    const doc = verifyDoc(read(args[0]));
    console.log(
      "目录",
      doc.revision,
      "·",
      doc.items.length,
      "个已签名插件 ·",
      doc.publishers.length,
      "位登记作者 ·",
      doc.revocations.length,
      "条撤销",
    );
  } else if (op === "sign" && (args.length === 3 || args.length === 4)) {
    const [index, secret, out, last] = args;
    const plan = registry(read(index));
    const items = plan.items.map(({ file, category, tags }) => {
      assert(
        /^packages\/[a-z0-9.-]+\.dhplugin$/.test(file),
        "包须放在 packages 目录",
      );
      const { pkg, digest } = inspect(read(resolve(dirname(index), file)));
      return { category, tags, digest, package: pkg };
    });
    const doc: Catalog = { ...plan, items };
    check(doc);
    if (last) {
      const prior = verifyDoc(read(last));
      assert(doc.revision > prior.revision, "修订号必须递增");
      for (const before of prior.items) {
        const now = doc.items.find((it) => it.package.id === before.package.id);
        if (now && before.digest !== now.digest)
          upgrade(before.package, now.package);
      }
      for (const before of prior.revocations)
        assert(
          doc.revocations.some(
            (r) => r.kind === before.kind && r.value === before.value,
          ),
          "不能移除旧撤销",
        );
    }
    const key = createPrivateKey(readFileSync(secret));
    assert.equal(pub(key), ROOT, "需要目录签名密钥");
    const bundle = {
      format: 1,
      catalog: doc,
      signature: sign(
        null,
        Buffer.from(prefix + JSON.stringify(canonical(doc))),
        key,
      ).toString("hex"),
    };
    assert(
      Buffer.byteLength(JSON.stringify(bundle, null, 2)) < 6 * 1024 * 1024,
      "目录过大",
    );
    verifyDoc(bundle);
    create(out, bundle);
  } else throw Error(help);
}
try {
  main();
} catch (error) {
  console.error(messageOf(error));
  process.exitCode = 1;
}
