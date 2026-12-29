import test from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { verifyCatalog, ratings, fingerprint } from "./catalog.mjs";
import { normalize } from "./contract.mjs";
import { simulate } from "./replay.mjs";
import { compare } from "./versions.mjs";
const sdk = fileURLToPath(new URL(".", import.meta.url));
const json = (...path) => JSON.parse(readFileSync(join(sdk, ...path), "utf8"));
const sample = (name) => json("v3", name + ".json");
const cli = (file, ...args) => {
  const run = spawnSync(process.execPath, [join(sdk, file + ".mjs"), ...args], {
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr || String(run.error));
  return run.stdout;
};
const signed = existsSync(join(sdk, "../market/catalog.json"));
test("an independent author can start, replay, sign and check a submission", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dh-author-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const starter = join(dir, "app"),
    key = join(dir, "test.pem"),
    proof = join(dir, "public.json"),
    src = join(starter, "manifest.json"),
    out = join(starter, "release.dhplugin");
  cli("pack", "init", "signals", "dev.example.signals", "Demo", starter);
  assert.throws(() =>
    cli("pack", "init", "signals", "dev.example.signals", "Demo", starter),
  );
  assert.equal(
    JSON.parse(cli("pack", "replay", src, join(starter, "replay.json")))
      .cards[0].value,
    2,
  );
  cli("pack", "keygen", key);
  assert.throws(() => cli("pack", "keygen", key));
  cli("pack", "build", src, out, key);
  cli("pack", "check", out);
  cli("market", "prove", "demo-user", "Demo", key, proof);
  cli("market", "verify-author", proof);
  if (signed) {
    const catalog = join(sdk, "../market/catalog.json");
    cli("market", "check-submission", "demo-user", proof, out, catalog);
    assert.throws(() =>
      cli("market", "check-submission", "another-user", proof, out, catalog),
    );
  }
  const edited = JSON.parse(readFileSync(out));
  edited.name = "Changed";
  writeFileSync(out, JSON.stringify(edited));
  assert.throws(() => cli("pack", "check", out));
});
test("declarative templates produce deterministic results and keep private values out of OBS", () => {
  const events = sample("replay");
  const feedback = simulate(sample("signals"), events);
  assert.deepEqual(
    feedback.cards.map((c) => c.value),
    [2, 1, 0],
  );
  assert.equal(feedback.data.memo, "已切换到备用麦克风");
  const publicSide = feedback.cards.at(-1).overlay;
  assert.deepEqual(
    publicSide.blocks.map((c) => c.kind),
    ["value", "value"],
  );
  assert(!JSON.stringify(publicSide).includes(feedback.data.memo));
  assert.deepEqual(
    simulate(sample("votegrid"), events).cards.map((c) => c.value),
    [1, 1, 0],
  );
  const translated = simulate(sample("interpreter"), events);
  assert.equal(translated.data.translated, "来自新加坡的问候");
  assert.equal(translated.cards.at(-1).overlay, null);
  assert.equal(
    simulate(sample("copilot"), events).effects[0].effect,
    "service",
  );
  assert.deepEqual(
    simulate(sample("backers"), events).cards.map((c) => c.value),
    [1, 1, 0],
  );
  assert.throws(() => simulate(json("examples", "support.dhplugin"), events));
});
test("host-only operations, public controls and inconsistent private migrations are rejected", () => {
  for (const change of [
    (p) => (p.api = 2),
    (p) => (p.program.data.quota = 128000),
    (p) => (p.program.data.version = 3),
    (p) => (p.program.panels[0].blocks[2].public = true),
    (p) => (p.program.panels[0].blocks[3].public = true),
    (p) => (p.program.panels[0].blocks[1].metric = "unlisted"),
    (p) => (p.program.panels[0].html = "<div/>"),
    (p) => p.permissions.push("network"),
    (p) => p.permissions.push("controls"),
    (p) => {
      p.permissions.push("reply");
      p.program.rules[0].text = "{data.memo}";
      p.program.rules[0].effect = "reply";
    },
    (p) => (p.program.rules[2].effect = "scene"),
    (p) =>
      (p.program.data = {
        version: 2,
        quota: 1024,
        migrations: [{ from: 1, rename: { a: "b" }, remove: ["b"] }],
      }),
    (p) => (p.version = "1.0"),
    (p) => (p.version = "1.2.3-01"),
  ]) {
    const p = sample("signals");
    change(p);
    assert.throws(() => normalize(p), String(change));
  }
  const p = sample("interpreter");
  p.program.services[0].endpoint = "https://example.org";
  assert.throws(() => normalize(p));
  const denied = sample("signals");
  denied.program.data.quota = 128;
  assert.throws(() =>
    simulate(denied, {
      events: [
        { kind: "button", content: "memo_input", input: "字".repeat(120) },
      ],
    }),
  );
});
test("version precedence handles prereleases and ignores build identifiers", () => {
  assert.equal(compare("1.0.1+2", "1.0.1+1"), 0);
  assert.equal(compare("1.0.0", "1.0.0-alpha.1"), 1);
  assert.equal(compare("1.0.0-rc.9", "1.0.0-rc.10"), -1);
  assert.equal(compare("1.10.0", "1.2.0"), 1);
});
test(
  "the catalogue verifies in the CLI and browser and matches the downloads",
  { skip: !signed },
  async () => {
    const root = "../market/",
      envelope = json(root, "catalog.json"),
      doc = await verifyCatalog(envelope);
    cli("market", "verify", join(sdk, root, "catalog.json"));
    const registry = json(root, "registry.json");
    assert.equal(doc.items.length, registry.items.length);
    assert.deepEqual(doc.publishers, registry.publishers);
    assert.equal(doc.revision, registry.revision);
    assert.equal(doc.updated, registry.updated);
    assert.deepEqual(doc.revocations, registry.revocations);
    for (const [i, item] of doc.items.entries()) {
      const { file, category, tags } = registry.items[i];
      assert.match(file, /^packages\/[a-z0-9.-]+\.dhplugin$/);
      const pkg = json(root, file);
      assert.deepEqual(pkg, item.package);
      assert.equal(await fingerprint(pkg), item.digest);
      assert.deepEqual([category, tags], [item.category, item.tags]);
      assert(cli("pack", "check", join(sdk, root, file)).includes(item.digest));
    }
    const copy = structuredClone(envelope);
    copy.catalog.revision++;
    await assert.rejects(verifyCatalog(copy));
  },
);
test("only the latest eligible rating from a non-author counts", () => {
  const doc = {
    publishers: [{ key: "demo", github: "demo" }],
    items: [{ package: { id: "dev.plugin", publisher: { key: "demo" } } }],
  };
  const row = (login, n) => ({
    title: "[review] dev.plugin " + n,
    user: { login, type: "User" },
  });
  const feedback = [
    row("ali", 4),
    row("ALI", 1),
    row("demo", 5),
    row("b", 2),
    { ...row("automaton", 5), locked: true },
    { ...row("cid", 5), pull_request: {} },
    { ...row("d", 1), state_reason: "not_planned" },
    row("e", 7),
  ];
  assert.deepEqual(ratings(doc, feedback).get("dev.plugin"), {
    sum: 6,
    count: 2,
  });
});
