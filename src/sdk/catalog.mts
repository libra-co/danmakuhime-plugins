// Browser-safe catalogue reader. Never parses or instantiates a WebAssembly guest.
import type { PluginPackage, Publisher, SignedPackage } from "./index.js";
import { isRecord } from "./values.mjs";
import { canonical } from "./contract.mjs";

export interface Identity {
  github: string;
  name: string;
  key: string;
  proof: string;
}
export interface CatalogItem {
  category: string;
  tags: string[];
  digest: string;
  package: SignedPackage;
}
export interface Revocation {
  kind: "id" | "publisher" | "digest";
  value: string;
  reason: string;
}
export interface Catalog {
  revision: number;
  updated: string;
  items: CatalogItem[];
  publishers: Identity[];
  revocations: Revocation[];
}
export interface CatalogEnvelope {
  format: 1;
  catalog: Catalog;
  signature: string;
}
export interface Score {
  sum: number;
  count: number;
}
export const ROOT =
  "85568c3e4cba512cbef8db5a15172fdbdc62f080f39db011f66379ba2d93b1f5";
export const prefix = "DanmakuHime Marketplace v1\n";
export const certificate =
  "DanmakuHime Publisher v1\nlibra-co/danmakuhime-plugins\n";
export const issues =
  "https://api.github.com/repos/libra-co/danmakuhime-plugins/issues?state=all&per_page=100&sort=created&direction=desc";
const bytes = (s: string) => new TextEncoder().encode(s);
function assert(ok: unknown, why = "目录签名或内容不一致"): asserts ok {
  if (!ok) throw Error(why);
}
function decode(hex: unknown, len: number) {
  assert(
    typeof hex === "string" &&
      hex.length === len * 2 &&
      /^[0-9a-f]+$/.test(hex),
  );
  return Uint8Array.from(hex.match(/../g) ?? [], (s) => parseInt(s, 16));
}
async function verify(publicKey: unknown, signature: unknown, text: string) {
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
export async function fingerprint(pkg: unknown) {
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
export async function verifyPackage(
  pkg: PluginPackage,
  publisher: unknown,
): Promise<Publisher> {
  assert(
    isRecord(publisher) &&
      typeof publisher.key === "string" &&
      typeof publisher.signature === "string" &&
      Object.keys(publisher).sort().join(",") === "key,signature",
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
  return { key: publisher.key, signature: publisher.signature };
}
export async function verifyAuthor(identity: unknown): Promise<Identity> {
  assert(isRecord(identity), "发布者证明格式不完整");
  const { github, name, key, proof } = identity;
  assert(
    typeof github === "string" &&
      typeof key === "string" &&
      typeof proof === "string" &&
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
  return { github, name, key, proof };
}
// Shape checks apply to network responses and local snapshots alike. Only the
// verification functions below establish trust. They never run guest code.
export function assertEnvelope(
  value: unknown,
): asserts value is CatalogEnvelope {
  assert(
    isRecord(value) &&
      value.format === 1 &&
      typeof value.signature === "string" &&
      isRecord(value.catalog),
  );
  const doc = value.catalog;
  assert(
    typeof doc.revision === "number" &&
      Number.isSafeInteger(doc.revision) &&
      doc.revision > 0 &&
      typeof doc.updated === "string",
  );
  assert(
    Array.isArray(doc.items) &&
      doc.items.length <= 256 &&
      Array.isArray(doc.publishers) &&
      doc.publishers.length <= 128 &&
      Array.isArray(doc.revocations) &&
      doc.revocations.length <= 1024,
  );
  for (const row of doc.publishers) {
    assert(
      isRecord(row) &&
        typeof row.github === "string" &&
        typeof row.name === "string" &&
        typeof row.key === "string" &&
        typeof row.proof === "string",
    );
  }
  for (const row of doc.revocations) {
    assert(
      isRecord(row) &&
        (row.kind === "id" ||
          row.kind === "publisher" ||
          row.kind === "digest") &&
        typeof row.value === "string" &&
        typeof row.reason === "string",
    );
  }
  for (const row of doc.items) {
    assert(
      isRecord(row) &&
        typeof row.category === "string" &&
        Array.isArray(row.tags) &&
        row.tags.every((tag: unknown) => typeof tag === "string") &&
        typeof row.digest === "string" &&
        isRecord(row.package),
    );
    const pkg = row.package;
    assert(
      !Object.hasOwn(pkg, "sdk") &&
        (pkg.api === 1 || pkg.api === 2 || pkg.api === 3) &&
        (pkg.api === 1
          ? !Object.hasOwn(pkg, "program")
          : isRecord(pkg.program) && Array.isArray(pkg.program.rules)),
    );
    for (const key of [
      "id",
      "name",
      "author",
      "description",
      "requires",
      "version",
      "wasm",
    ])
      assert(typeof pkg[key] === "string");
    assert(
      Array.isArray(pkg.permissions) &&
        pkg.permissions.every((p: unknown) => typeof p === "string") &&
        isRecord(pkg.publisher) &&
        typeof pkg.publisher.key === "string" &&
        typeof pkg.publisher.signature === "string",
    );
  }
}

export async function verifyCatalog(envelope: unknown): Promise<Catalog> {
  assertEnvelope(envelope);
  const { catalog: doc, signature } = envelope;
  await verify(ROOT, signature, prefix + JSON.stringify(canonical(doc)));
  const authors = new Map<string, Pick<Identity, "github" | "name">>(),
    users = new Set<string>(),
    seen = new Set<string>();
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
export function ratings(
  doc: {
    items: { package: { id: string; publisher: { key: string } } }[];
    publishers: Pick<Identity, "github" | "key">[];
  },
  list: unknown,
) {
  assert(Array.isArray(list), "无法读取社区评价");
  const authors = new Map(
    doc.items.map((i) => [
      i.package.id,
      doc.publishers.find((p) => p.key === i.package.publisher.key)?.github,
    ]),
  );
  const scores = new Map<string, Score>(),
    seen = new Set<string>();
  for (const r of list.slice(0, 100) as unknown[]) {
    if (
      !isRecord(r) ||
      !isRecord(r.user) ||
      typeof r.user.login !== "string" ||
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
