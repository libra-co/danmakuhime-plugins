// Tools for the signed, reviewable community catalogue. No packages are executed.
import { readFileSync, writeFileSync } from "node:fs";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from "node:crypto";
import { resolve, dirname } from "node:path";
import assert from "node:assert/strict";
import { canonical, normalize } from "./contract.mjs";
import { upgrade } from "./versions.mjs";

import { ROOT, prefix, certificate } from "./catalog.mjs";
const [op, ...args] = process.argv.slice(2);
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const create = (file, body) =>
  writeFileSync(file, JSON.stringify(body, null, 2) + "\n", { flag: "wx" });
const hex = (k, n) =>
  typeof k === "string" && k.length === n && /^[a-f0-9]+$/.test(k);
function identity(p) {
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
function pub(key) {
  assert.equal(key.asymmetricKeyType, "ed25519");
  return Buffer.from(
    createPublicKey(key).export({ format: "jwk" }).x,
    "base64url",
  ).toString("hex");
}
function signed(key, message, signature) {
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
function inspect(input) {
  const pkg = normalize(input);
  const { key, signature } = input.publisher || {};
  signed(
    key,
    Buffer.from(
      "DanmakuHime Extension v" + pkg.api + "\n" + JSON.stringify(pkg),
    ),
    signature,
  );
  pkg.publisher = { key, signature };
  assert(Buffer.byteLength(JSON.stringify(pkg, null, 2)) <= 786432, "插件过大");
  return {
    pkg,
    digest: createHash("sha256").update(JSON.stringify(pkg)).digest("hex"),
  };
}
function check(doc) {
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
function verifyDoc(envelope) {
  assert.equal(envelope.format, 1);
  signed(
    ROOT,
    Buffer.from(prefix + JSON.stringify(canonical(envelope.catalog))),
    envelope.signature,
  );
  check(envelope.catalog);
  return envelope.catalog;
}
function main() {
  if (op === "prove" && args.length === 4) {
    const [github, name, secret, output] = args;
    const k = createPrivateKey(readFileSync(secret));
    const p = { github: github.toLowerCase(), name, key: pub(k) };
    p.proof = sign(null, identity(p), k).toString("hex");
    create(output, p);
  } else if (op === "verify-author" && args.length === 1) {
    const p = read(args[0]);
    signed(p.key, identity(p), p.proof);
    console.log(p.github, p.name, p.key);
  } else if (op === "check-submission" && args.length === 4) {
    const [account, identityFile, packageFile, previous] = args;
    const p = read(identityFile);
    signed(p.key, identity(p), p.proof);
    assert.equal(
      p.github,
      account.toLowerCase(),
      "请与实际的 GitHub 提交账号核对",
    );
    const { pkg, digest } = inspect(read(packageFile));
    assert(
      p.key === pkg.publisher.key && p.name === pkg.author,
      "作者名称或公钥与提交的插件不一致",
    );
    const doc = verifyDoc(read(previous));
    const registered = doc.publishers.find(
      (v) => v.key === p.key || v.github === p.github,
    );
    if (registered) assert.deepEqual(registered, p, "与现有作者登记不一致");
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
      "· 身份声明与安装包一致，请人工核对账号、权限、演练结果和分发授权。",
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
    const doc = read(index);
    doc.items = doc.items.map(({ file, category, tags }) => {
      assert(
        /^packages\/[a-z0-9.-]+\.dhplugin$/.test(file),
        "包须放在 packages 目录",
      );
      const { pkg, digest } = inspect(read(resolve(dirname(index), file)));
      return { category, tags, digest, package: pkg };
    });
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
  } else
    throw Error(
      "使用 prove <GitHub> <作者> <私钥> <输出.json>、verify-author <文件>、verify <目录> 或 sign <清单> <目录私钥> <新文件> [旧目录]",
    );
}
try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
