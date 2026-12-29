// Browser-safe catalogue reader. Never parses or instantiates a WebAssembly guest.
import { canonical } from "./contract.mjs";

export const ROOT =
  "85568c3e4cba512cbef8db5a15172fdbdc62f080f39db011f66379ba2d93b1f5";
export const prefix = "DanmakuHime Marketplace v1\n";
export const certificate =
  "DanmakuHime Publisher v1\nlibra-co/danmakuhime-plugins\n";
export const issues =
  "https://api.github.com/repos/libra-co/danmakuhime-plugins/issues?state=all&per_page=100&sort=created&direction=desc";
const bytes = (s) => new TextEncoder().encode(s);
const assert = (ok, why = "目录签名或内容不一致") => {
  if (!ok) throw Error(why);
};
function decode(hex, len) {
  assert(
    typeof hex === "string" &&
      hex.length === len * 2 &&
      /^[0-9a-f]+$/.test(hex),
  );
  return Uint8Array.from(hex.match(/../g), (s) => parseInt(s, 16));
}
async function verify(publicKey, signature, text) {
  const engine = globalThis.crypto?.subtle;
  assert(engine, "请在 HTTPS 或 localhost 上打开，以便验证签名");
  const key = await engine.importKey(
    "raw",
    decode(publicKey, 32),
    "Ed25519",
    false,
    ["verify"],
  );
  assert(
    await engine.verify("Ed25519", key, decode(signature, 64), bytes(text)),
  );
}
export async function fingerprint(pkg) {
  const hash = await globalThis.crypto.subtle.digest(
    "SHA-256",
    bytes(JSON.stringify(pkg)),
  );
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
// The caller supplies the normalized unsigned body. A valid signature proves
// integrity under this key, not that the publisher was admitted to the market.
export async function verifyPackage(pkg, publisher) {
  assert(
    publisher && Object.keys(publisher).sort().join(",") === "key,signature",
    "签名字段不完整",
  );
  try {
    await verify(
      publisher.key,
      publisher.signature,
      "DanmakuHime Extension v" + pkg.api + "\n" + JSON.stringify(pkg),
    );
  } catch {
    throw Error("未能验证插件签名，请核对文件和当前环境的 Ed25519 支持");
  }
}
export async function verifyAuthor(identity) {
  const { github, name, key, proof } = identity ?? {};
  assert(
    typeof github === "string" &&
      typeof name === "string" &&
      name.trim() &&
      name.length <= 60 &&
      !/\p{Cc}/u.test(name) &&
      Object.keys(identity).sort().join(",") === "github,key,name,proof",
    "发布者证明格式不完整",
  );
  try {
    await verify(
      key,
      proof,
      certificate + JSON.stringify({ github, name, key }),
    );
  } catch {
    throw Error("发布者证明验签失败，请核对 author.json 与发布密钥");
  }
}
export async function verifyCatalog(envelope) {
  const { format, catalog: doc, signature } = envelope;
  assert(
    format === 1 && Number.isSafeInteger(doc?.revision) && doc.revision > 0,
  );
  await verify(ROOT, signature, prefix + JSON.stringify(canonical(doc)));
  const authors = new Map(),
    users = new Set(),
    seen = new Set();
  assert(
    doc.items.length <= 256 &&
      doc.publishers.length <= 128 &&
      doc.revocations.length <= 1024,
  );
  for (const { github, name, key, proof } of doc.publishers) {
    assert(!authors.has(key) && !users.has(github));
    await verifyAuthor({ github, name, key, proof });
    authors.set(key, { github, name });
    users.add(github);
  }
  for (const item of doc.items) {
    const { package: pkg, digest } = item;
    const { publisher, ...body } = pkg;
    const { key, signature } = publisher;
    const author = authors.get(key);
    assert(author && author.name === pkg.author && !seen.has(pkg.id));
    assert((await fingerprint(pkg)) === digest);
    await verify(
      key,
      signature,
      "DanmakuHime Extension v" + pkg.api + "\n" + JSON.stringify(body),
    );
    assert(
      !doc.revocations.some(
        (w) => ({ digest, publisher: key, id: pkg.id })[w.kind] === w.value,
      ),
    );
    seen.add(pkg.id);
  }
  return doc;
}
export function ratings(doc, list) {
  assert(Array.isArray(list), "无法读取社区评价");
  const authors = new Map(
    doc.items.map((i) => [
      i.package.id,
      doc.publishers.find((p) => p.key === i.package.publisher.key)?.github,
    ]),
  );
  const scores = new Map(),
    seen = new Set();
  for (const r of list.slice(0, 100)) {
    if (
      !r ||
      r.pull_request ||
      r.locked ||
      r.state_reason === "not_planned" ||
      r.user?.type !== "User"
    )
      continue;
    const login = r.user.login?.toLowerCase();
    const match =
      typeof r.title === "string" &&
      r.title.match(/^\[review\] ([a-z0-9.-]+) ([1-5])$/);
    if (!match || !login || login.length > 39) continue;
    const [, id, v] = match,
      k = id + "/" + login;
    if (!authors.has(id) || login === authors.get(id) || seen.has(k)) continue;
    seen.add(k);
    const entry = scores.get(id) || { sum: 0, count: 0 };
    entry.count++;
    entry.sum += Number(v);
    scores.set(id, entry);
  }
  return scores;
}
