import type { EditFixture } from "./fixtures.js";
import "./v1.test.mjs";
import { compilePlugin } from "./index.js";
import "./studio.test.mjs";
import "./author.test.mjs";
import "./workflows.test.mjs";
import "./lab.test.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { verifyCatalog, ratings, fingerprint } from "./catalog.mjs";
import { normalize } from "./contract.mjs";
import { asScenario, desktopEvents } from "./scenario.mjs";
import { simulate } from "./replay.mjs";
import { replayPackage } from "./debug.mjs";
import { compare } from "./versions.mjs";
const sdk = fileURLToPath(new URL(".", import.meta.url));
const json = (...path: string[]) =>
  JSON.parse(readFileSync(join(sdk, ...path), "utf8"));
const sample = (name: string) => json("recipes", name + ".json");
const cli = (file: string, ...args: string[]) => {
  const run = spawnSync(process.execPath, [join(sdk, file + ".mjs"), ...args], {
    encoding: "utf8",
  });
  assert.equal(
    run.status,
    0,
    run.stderr ||
      run.error?.message ||
      [file, args[0], run.signal ?? "unknown exit"].join(" "),
  );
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
  const edited = JSON.parse(readFileSync(out, "utf8"));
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
  assert(feedback.data);
  assert.equal(feedback.data.memo, "已切换到备用麦克风");
  const publicSide = feedback.cards.at(-1)?.overlay;
  assert(publicSide);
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
  assert.equal(translated.data?.translated, "来自新加坡的问候");
  assert.equal(translated.cards.at(-1)?.overlay, null);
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
  ] satisfies EditFixture[]) {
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
  const row = (login: string, n: number) => ({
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

test("blank starts without copying a live use case and replay checks the built signature", (t) => {
  const root = mkdtempSync(join(tmpdir(), "dh-blank-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "starter"),
    key = join(root, "author.pem"),
    file = join(path, "tool.dhplugin");
  cli("pack", "init", "blank", "example.counter", "Sample", path);
  cli("pack", "keygen", key);
  cli("pack", "build", join(path, "manifest.json"), file, key);
  const replay = () =>
    JSON.parse(
      cli("pack", "replay", file, join(path, "replay.json"), "--trace"),
    );
  const result = replay();
  assert.equal(result.cards[0].value, 1);
  assert.deepEqual(result.trace[0].applied, ["add"]);
  const p = JSON.parse(readFileSync(file, "utf8"));
  p.name = "edited";
  writeFileSync(file, JSON.stringify(p));
  assert.throws(replay, /签名/);
});

test(
  "a complete submission checks name, directory, license, signature and fixture",
  { skip: !signed },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), "dh-submit-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const id = "dev.example.first",
      app = join(root, id, "1.0.0");
    mkdirSync(join(root, id));
    cli("pack", "init", "signals", id, "Public demo", app);
    const key = join(root, "author.pem"),
      pkg = join(app, "test.dhplugin");
    cli("pack", "keygen", key);
    cli(
      "market",
      "prove",
      "demo-account",
      "Public demo",
      key,
      join(app, "author.json"),
    );
    cli("pack", "build", join(app, "manifest.json"), pkg, key);
    const check = () =>
      cli(
        "market",
        "check-folder",
        "demo-account",
        app,
        join(sdk, "../market/catalog.json"),
      );
    assert.throws(check, /README/);
    writeFileSync(join(app, "README.md"), "Description");
    assert.throws(check, /LICENSE/);
    writeFileSync(join(app, "LICENSE"), "Permission");
    assert.match(check(), /dev\.example\.first/);
    writeFileSync(join(app, "local.pem"), "placeholder");
    assert.throws(check, /敏感文件/);
    rmSync(join(app, "local.pem"));
    writeFileSync(join(app, "replay.json"), '{"events":[]}');
    assert.throws(check, /replay.json/);
  },
);

// Minimal self-contained module that proposes a fixed JSON answer. Use a
// real Wasm module so packaging, worker boundaries and memory are all tested.
function tinySelector(value: unknown, { result = 0x7e, pages = 1 } = {}) {
  const u = (n: number): number[] =>
    n < 128 ? [n] : [(n % 128) + 128, ...u(n >> 7)];
  const str = (s: string) => {
    const bytes = [...new TextEncoder().encode(s)];
    return [...u(bytes.length), ...bytes];
  };
  const section = (type: number, payload: number[]) => [
    type,
    ...u(payload.length),
    ...payload,
  ];
  const text = JSON.stringify(value),
    n = Buffer.byteLength(text);
  const dataLen = u(n);
  if (dataLen[dataLen.length - 1] & 64)
    (dataLen.push(0), (dataLen[dataLen.length - 2] |= 128));
  const answer = [0, result === 0x7e ? 0x42 : 0x41, ...dataLen, 0x0b];
  return Buffer.from([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    ...section(1, [2, 0x60, 0, 1, 0x7f, 0x60, 3, 0x7f, 0x7f, 0x7f, 1, result]),
    ...section(3, [2, 0, 1]),
    ...section(5, [1, 1, 1, ...u(pages)]),
    ...section(7, [
      3,
      ...str("memory"),
      2,
      0,
      ...str("input"),
      0,
      0,
      ...str("on_event"),
      0,
      1,
    ]),
    ...section(10, [
      2,
      5,
      0,
      0x41,
      0x80,
      62, // Keep the input at 7936, clear of the largest test response.
      0x0b,
      ...u(answer.length),
      ...answer,
    ]),
    ...section(11, [1, 0, 0x41, 0, 0x0b, ...str(text)]),
  ]).toString("base64");
}
test("source inspection includes the project selector without running it or replacing a packaged guest", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dh-source-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "manifest.json"),
    binary = join(dir, "selector.wasm"),
    out = join(dir, "packed.dhplugin"),
    only = join(dir, "declarative.dhplugin"),
    key = join(dir, "test.pem");
  const doctor = (path: string) => JSON.parse(cli("pack", "doctor", path));
  const p = json("starter", "ideas.json");
  writeFileSync(src, JSON.stringify(p));
  cli("pack", "keygen", key);
  cli("pack", "build", src, only, key);
  const original = doctor(only);
  assert.equal(original.demo.status, "verified");
  const copy = join(dir, "independent.json");
  writeFileSync(copy, JSON.stringify(p));
  const standalone = doctor(copy);
  // Neither a declarative replay nor the guest could satisfy this demo.
  p.program.demo.events[2].expect.metrics.ideas = 500;
  writeFileSync(src, JSON.stringify(p));
  writeFileSync(binary, Buffer.from(tinySelector([]), "base64"));
  cli("pack", "pack", src, binary, out);
  const report = doctor(src);
  assert.equal(report.guest, true);
  assert.equal(report.signed, false);
  assert.equal(report.demo.status, "manual");
  assert.equal(report.digest, doctor(out).digest);
  assert.match(cli("pack", "check", src), new RegExp(report.digest));
  assert.deepEqual(doctor(only), original);
  assert.equal(standalone.guest, false);
  assert.deepEqual(doctor(copy), standalone);
  writeFileSync(binary, "invalid");
  assert.throws(() => cli("pack", "check", src));
  assert.equal(doctor(out).digest, report.digest);
  assert.deepEqual(doctor(only), original);
});
test("author commands cannot silently drop the project selector even without an embedded demo", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dh-selector-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "manifest.json"),
    binary = join(dir, "selector.wasm"),
    fixture = join(dir, "replay.json"),
    out = join(dir, "missing.dhplugin"),
    key = join(dir, "test.pem");
  const p = json("starter", "ideas.json");
  writeFileSync(fixture, JSON.stringify(p.program.demo));
  delete p.program.demo;
  writeFileSync(src, JSON.stringify(p));
  writeFileSync(binary, Buffer.from(tinySelector([]), "base64"));
  cli("pack", "keygen", key);
  for (const args of [
    ["build", src, out, key],
    ["sign", src, key, out],
    ["replay", src, fixture],
    ["replay", src, fixture, "--allow-wasm"],
    ["flow", src, src, fixture],
    ["migration", src, src, fixture],
  ])
    assert.throws(() => cli("pack", ...args), /selector\.wasm.*pack/);
  assert(!existsSync(out));
  const real = join(dir, "compiled.wasm");
  writeFileSync(real, readFileSync(binary));
  for (const bytes of [Buffer.alloc(0), Buffer.alloc(524289), null]) {
    if (bytes) writeFileSync(binary, bytes);
    else {
      rmSync(binary);
      symlinkSync(join(dir, "missing.wasm"), binary);
    }
    assert.throws(() => cli("pack", "pack", src, binary, out), /模块/);
    assert.throws(() => cli("pack", "watch", dir, "--once"), /模块/);
    const result = spawnSync(process.execPath, [
      join(sdk, "pack.mjs"),
      "doctor",
      src,
    ]);
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout.toString()).code, "FILE");
    assert(!existsSync(out));
  }
  rmSync(binary);
  symlinkSync(real, binary);
  assert.throws(() => cli("pack", "pack", src, binary, out), /普通文件/);
  assert.throws(() => cli("pack", "watch", dir, "--once"), /普通文件/);
  assert(!existsSync(out));
});
test("a typed selector compiles to the same package as the CLI and still requires consent", async (t) => {
  const source = sample("signals");
  const selector = Buffer.from(tinySelector(["main_audio"]), "base64");
  const pkg = compilePlugin(source, { selector });
  const root = mkdtempSync(join(tmpdir(), "dh-typed-selector-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const wasm = join(root, "selector.wasm");
  const output = join(root, "preview.dhplugin");
  writeFileSync(wasm, selector);
  cli("pack", "pack", join(sdk, "recipes", "signals.json"), wasm, output);
  assert.deepEqual(pkg, JSON.parse(readFileSync(output, "utf8")));
  assert(!Object.hasOwn(source, "wasm"));
  await assert.rejects(
    replayPackage(pkg, { events: [{ kind: "chat", content: "没声音" }] }),
    /allow-wasm/,
  );
  for (const bad of [new Uint8Array(), new Uint8Array(512 * 1024 + 1)])
    assert.throws(() => compilePlugin(source, { selector: bad }), /selector/);
  assert.throws(
    () => Reflect.apply(compilePlugin, null, [source, {}]),
    /selector/,
  );
});

test("only opt-in workers execute selectors and host checks still gate writes", async () => {
  const p = normalize(sample("signals"));
  assert(p.program);
  const decision = {
    rules: ["main_audio"],
    data: { put: { hidden: "private" } },
  };
  p.wasm = tinySelector(decision);
  const yes = {
    kind: "chat",
    content: "没声音",
    viewer: "a",
    event_id: "evt-1",
  };
  const events = [
    { ...yes, event_id: "miss", content: "hello" },
    yes,
    yes,
    { ...yes, event_id: "again", after: 1 },
  ];
  await assert.rejects(replayPackage(p, { events }), /allow-wasm/);
  const replay = async (e: unknown[]) => {
    const result = await replayPackage(
      p,
      { events: e },
      { allowWasm: true, trace: true },
    );
    const { data } = result;
    assert(data);
    return { ...result, data };
  };
  const x = await replay(events);
  assert.equal(x.data.hidden, "private");
  assert.equal(x.cards[0].value, 1);
  assert.deepEqual(x.trace[1].selected, ["main_audio"]);
  assert.equal(x.trace[0].skipped[0].reason, "condition");
  assert.equal(x.trace[2].skipped[0].reason, "duplicate");
  assert.equal(x.trace[3].skipped[0].reason, "member_cooldown");
  assert(!JSON.stringify(x.cards.at(-1)?.overlay).includes("private"));
  for (const event of [
    events[0],
    { ...yes, recovered: true },
    { ...yes, kind: "gift" },
  ])
    assert.equal((await replay([event])).data.hidden, undefined);
  p.program.rules[0].when = { key: "ok", equals: true };
  assert.equal((await replay([yes])).data.hidden, undefined);
});
test("meter frames use the exact rehearsal calls, omit duplicates and stay out of normal output", async () => {
  const p = normalize(sample("signals"));
  p.wasm = tinySelector({
    rules: ["main_audio"],
    data: { put: { memo: "本地状态" } },
  });
  const first = { kind: "chat", content: "没声音", event_id: "first" };
  const events = [first, first, { kind: "chat", content: "你好", after: 4 }];
  const plain = await replayPackage(p, events, {
    allowWasm: true,
    trace: true,
  });
  assert.ok(!Object.hasOwn(plain, "measurements"));
  const { measurements, ...measured } = await replayPackage(p, events, {
    allowWasm: true,
    trace: true,
    measure: true,
  });
  assert.deepEqual(measured, plain);
  assert(measurements && measurements[0].expected);
  assert.deepEqual(
    measurements.map((m) => m.index),
    [1, 3],
  );
  assert.equal(JSON.parse(measurements[1].body).data.memo, "本地状态");
  assert.deepEqual(JSON.parse(measurements[0].expected).rules, ["main_audio"]);
  const legacy = await replayPackage(
    json("examples", "questions.dhplugin"),
    [
      { kind: "chat", content: "提问 你好", recovered: true },
      { kind: "chat", content: "提问 今天好吗？" },
    ],
    { allowWasm: true, measure: true },
  );
  assert(legacy.measurements);
  assert.deepEqual(
    legacy.measurements.map((c) => [c.index, c.kind, c.cents]),
    [[2, 1, 0]],
  );
});
test("budget requires explicit trust, WebAssembly and matching events before using Cargo", async (t) => {
  const pkg = join(sdk, "examples", "questions.dhplugin");
  const fixture = join(sdk, "examples", "replay.json");
  const { budget } = await import("./budget.mjs");
  await assert.rejects(
    budget(
      json("examples", "questions.dhplugin"),
      json("examples", "replay.json"),
    ),
    /--allow-wasm/,
  );
  assert.throws(() => cli("pack", "budget", pkg, fixture), /--allow-wasm/);
  const dir = mkdtempSync(join(tmpdir(), "dh-no-calls-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const none = join(dir, "none.json");
  writeFileSync(none, JSON.stringify([{ kind: "disconnect" }]));
  assert.throws(
    () => cli("pack", "budget", pkg, none, "--allow-wasm"),
    /没有调用模块/,
  );
  assert.throws(
    () =>
      cli(
        "pack",
        "budget",
        join(sdk, "recipes", "signals.json"),
        fixture,
        "--allow-wasm",
      ),
    /WebAssembly/,
  );
});
// Rust stays optional, including for the standard Node test suite. Only run
// the known sample and generated selectors here, never marketplace uploads.
if (process.env.DH_CHECK_METER === "1") {
  test("wasmi measures all three package formats without leaking input in stdout", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "dh-budget-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const fixture = join(dir, "events.json");
    const chat = {
      kind: "chat",
      content: "提问 合成内容仅供演练",
      event_id: "first",
    };
    writeFileSync(
      fixture,
      JSON.stringify([chat, chat, { ...chat, event_id: "next", after: 3 }]),
    );
    const templates = [
      json("examples", "questions.dhplugin"),
      { ...json("examples", "checkin.json"), wasm: tinySelector([]) },
      { ...normalize(sample("signals")), wasm: tinySelector([]) },
    ];
    for (const p of templates) {
      const file = join(dir, p.api + ".dhplugin");
      writeFileSync(file, JSON.stringify(p));
      const out = cli(
        "pack",
        "budget",
        file,
        fixture,
        "--allow-wasm",
        "--json",
      );
      assert.doesNotMatch(out, /合成内容|expected|body|measurements/);
      const report: {
        limit: number;
        events: number;
        max: number;
        calls: {
          index: number;
          cold: number;
          sequence: number;
          sameAfterRestart: boolean;
        }[];
      } = JSON.parse(out);
      assert.equal(report.limit, 250000);
      assert.equal(report.events, 3);
      assert.deepEqual(
        report.calls.map((row) => row.index),
        [1, 3],
      );
      assert.ok(
        report.calls.every(
          (row) => row.cold > 0 && row.sequence > 0 && row.sameAfterRestart,
        ),
      );
      assert.ok(report.max <= report.limit);
    }
  });
}
test("static ABI validation, memory cap and bounded selector proposals", async () => {
  const p = normalize(sample("signals"));
  const run = () =>
    replayPackage(
      p,
      { events: [{ kind: "chat", content: "没声音" }] },
      { allowWasm: true },
    );
  p.wasm = tinySelector([], { result: 0x7f });
  assert.throws(() => normalize(p), /on_event/);
  p.wasm = tinySelector([], { pages: 65 });
  await assert.rejects(run, /内存/);
  p.wasm = tinySelector(["no_such_rule"]);
  await assert.rejects(run, /未知/);
  for (const data of [
    { put: { a: 1 }, remove: ["a"] },
    { put: { unusual_key: "x".repeat(6500) } },
    { remove: Array.from({ length: 33 }, (_, i) => "key" + i) },
  ]) {
    p.wasm = tinySelector({ rules: ["main_audio"], data });
    await assert.rejects(run, /提案|配额/);
  }
});
test("desktop arrays round trip through the CLI without exporting simulated settings or grants", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dh-desktop-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = join(dir, "scenario.json"),
    out = join(dir, "desktop.json");
  const fixture = {
    ...sample("replay"),
    settings: { sample: "local only" },
    grants: ["chat"],
  };
  writeFileSync(project, JSON.stringify(fixture));
  const opts = spawnSync(
    process.execPath,
    [join(sdk, "pack.mjs"), "desktop-events", project],
    { encoding: "utf8" },
  );
  assert.equal(opts.status, 0);
  assert.match(opts.stderr, /设置与模拟权限/);
  assert.deepEqual(JSON.parse(opts.stdout), fixture.events);
  assert.match(cli("pack", "desktop-events", project, out), /已导出/);
  assert.throws(() => cli("pack", "desktop-events", project, out));
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), fixture.events);
  const pkg = join(sdk, "recipes", "signals.json");
  const expected = simulate(sample("signals"), { events: fixture.events });
  assert.deepEqual(
    JSON.parse(cli("pack", "replay", pkg, out)),
    JSON.parse(JSON.stringify(expected)),
  );
  assert.deepEqual(
    await replayPackage(sample("signals"), fixture.events),
    expected,
  );
  assert.deepEqual(desktopEvents(fixture.events), {
    events: fixture.events,
    hasOptions: false,
  });
});

test("rehearsal reports the invalid event, rejects unknown export fields and accepts exactly 50 events", () => {
  const msg = { kind: "chat", content: "提问 你好" };
  assert.equal(asScenario(Array(50).fill(msg)).events.length, 50);
  for (const input of [
    null,
    {},
    [],
    Array(51).fill(msg),
    { events: [msg], grants: "chat" },
    { events: [msg], settings: [] },
    [{ ...msg, content: "x".repeat(524288) }],
  ])
    assert.throws(() => asScenario(input));
  for (const bad of [
    null,
    { kind: "missing" },
    { kind: "source_chat" },
    { kind: "service_result" },
    { ...msg, after: 86401 },
    { ...msg, cents: -1 },
    { ...msg, content: {} },
    { ...msg, viewer: 7 },
    { ...msg, role: "unknown" },
    { ...msg, recovered: "false" },
  ]) {
    assert.throws(() => desktopEvents([msg, bad]), /第 2 条事件/);
  }
  assert.throws(
    () => desktopEvents([{ ...msg, extra: "private" }]),
    /以外的字段/,
  );
});

test("an explicit string id does not collide with the ordinal of an unnamed event", async () => {
  const msg = { kind: "chat", content: "没声音" };
  const named = { ...msg, event_id: "0", after: 3 };
  const events = [msg, named, { ...named, after: 5 }];
  const check = (result: import("./result.js").TracedResult) => {
    assert.ok(!result.trace[1].skipped.some((x) => x.reason === "duplicate"));
    assert.ok(result.trace[2].skipped.some((x) => x.reason === "duplicate"));
  };
  check(simulate(sample("signals"), events, { trace: true }));
  check(
    await replayPackage(json("examples", "questions.dhplugin"), events, {
      trace: true,
      allowWasm: true,
    }),
  );
});

test("legacy module and rule examples replay with the public SDK", async () => {
  const q = json("examples", "questions.dhplugin");
  const e = { kind: "chat", content: "几点开始？" };
  const r = await replayPackage(
    q,
    { events: [e, { ...e, recovered: true }] },
    { allowWasm: true },
  );
  assert.equal(r.effects.length, 1);
  assert.equal(r.effects[0].effect, "note");
  const game = json("examples", "goal.dhplugin");
  assert.equal(
    (await replayPackage(game, json("examples", "replay.json"))).cards[0].value,
    10000,
  );
});
