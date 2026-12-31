import { simulate } from "./replay.mjs";
// All fixtures are synthetic. No signing keys, installed packages or live devices.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { normalize } from "./contract.mjs";
import { auditArtifact, inspectProject, simulateMigration } from "./studio.mjs";
import { rehearseFlow } from "./flow.mjs";
import { diagnose } from "./diagnose.mjs";
import { minimumDesktop } from "./scenario.mjs";
import { matchesSearch, suggestedTasks } from "./discovery.mjs";
import { studioStarters } from "./starter.mjs";
const bundle = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const load = (name: string) => JSON.parse(readFileSync(bundle(name), "utf8"));
const starter = (name: string) => load("./starter/" + name + ".json");
const tmp = (t: import("node:test").TestContext) => {
  const d = mkdtempSync(join(tmpdir(), "dh-studio-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const cli = (...args: string[]) =>
  execFileSync(process.execPath, [bundle("./pack.mjs"), ...args], {
    encoding: "utf8",
    timeout: 15000,
  });
test("all starters include a business assertion, a denial and full runnable rule coverage", async (t) => {
  const path = tmp(t);
  for (const name of [
    "blank",
    "ideas",
    "relay",
    "avcheck",
    "rundown",
    "votegrid",
    "signals",
    "interpreter",
    "copilot",
    "backers",
    ...studioStarters,
  ]) {
    const root = join(path, name);
    cli("init", name, "org.sample." + name, "Demo", root);
    const a = await inspectProject(root);
    assert.deepEqual(a.missed, [], name);
    assert(!a.demoChanged, name);
    const { events }: import("./index.js").Scenario = JSON.parse(
      readFileSync(join(root, "replay.json"), "utf8"),
    );
    assert(
      events.some(
        (v) => v.expect?.metrics || v.expect?.data || v.expect?.applied?.length,
      ),
      name,
    );
    assert(
      events.some(
        (v) =>
          v.expect?.applied?.length === 0 || v.expect?.reason === "permission",
      ),
      name,
    );
  }
});
test("a delivery owns its slot at 99,100 and the 101st request never ejects accepted work", async () => {
  for (const [occupied, status, expected] of [
    [98, "queued", 99],
    [99, "queued", 100],
    [100, "overflow", 100],
  ]) {
    const plan = {
      occupied,
      steps: [
        {
          at: 0,
          event: { kind: "button", content: "send" },
          expect: { outcomes: [status], pending: expected },
        },
        {
          at: 2,
          forward: { reference: "request-1", rule: "idea" },
          expect: {
            outcomes: [occupied === 100 ? "missing" : "queued"],
            pending: expected,
          },
        },
      ],
    };
    await rehearseFlow([starter("producer"), starter("clipdesk")], plan);
  }
});
test("cooldown and mismatched topic leave the original request usable, committed writes never repeat", async () => {
  const files = [starter("producer"), starter("clipdesk")];
  const receiver = files[1].program.rules.find(
    (r: { id: string }) => r.id === "idea",
  );
  receiver.cooldown = 60;
  const send = { kind: "button", content: "send" } as const;
  const forward = (reference: string) => ({ reference, rule: "idea" });
  const plan: import("./flow.mjs").FlowPlan = {
    steps: [
      { at: 0, event: send },
      { at: 1, forward: forward("request-1") },
      { at: 2, event: send },
      {
        at: 3,
        forward: forward("request-3"),
        expect: { outcomes: ["cooldown"], retryAfter: 58, pending: 2 },
      },
      {
        at: 61,
        forward: forward("request-3"),
        expect: { outcomes: ["queued"], pending: 2 },
      },
    ],
  };
  await rehearseFlow(files, plan);
  receiver.write = { key: "processed", op: "increment", value: 1 };
  plan.steps[3].expect = {
    outcomes: ["cooldown"],
    saved: true,
    pending: 1,
    data: { receiver: { processed: 2 } },
  };
  plan.steps[4].expect = {
    outcomes: ["missing"],
    data: { receiver: { processed: 2 } },
  };
  await rehearseFlow(files, plan);
  receiver.topic = "thanks";
  await rehearseFlow(files, {
    steps: [
      plan.steps[0],
      {
        at: 1,
        forward: forward("request-1"),
        expect: { outcomes: ["incompatible"], pending: 1 },
      },
    ],
  });
});
test("structured handoff acknowledges receipt, completion and expiry without exposing private text", async () => {
  const plan = load("./flow.json"),
    files = [starter("producer"), starter("clipdesk")];
  const out = await rehearseFlow(files, plan);
  assert.equal(out.checks, 6);
  assert(!JSON.stringify(out).includes("房管建议"));
  plan.steps[3].expect.pending = 1;
  await assert.rejects(rehearseFlow(files, plan), /第 4 步/);
});
test("a cancelled marker closes its handoff, and only speech is submitted", async () => {
  const files = [starter("producer"), starter("clipdesk")];
  const marker = (result: string) => ({
    steps: [
      { at: 0, event: { kind: "button", content: "send" } },
      { at: 1, forward: { reference: "request-1", rule: "selected" } },
      { at: 2, resolve: { reference: "request-2", result } },
    ],
  });
  const end = (await rehearseFlow(files, marker("cancelled"))).steps.at(-1);
  assert(end);
  assert.equal(end.pending, 0);
  assert.deepEqual(
    end.receipts.map(({ actor, reference, status }) => [
      actor,
      reference,
      status,
    ]),
    [
      ["receiver", "request-2", "cancelled"],
      ["sender", "request-1", "cancelled"],
    ],
  );
  await assert.rejects(rehearseFlow(files, marker("submitted")), /播报/);
  const speak = (result: string) =>
    rehearseFlow([starter("earpiece"), files[0]], {
      steps: [
        { at: 0, event: { kind: "button", content: "test" } },
        { at: 1, resolve: { reference: "request-1", result } },
      ],
    });
  assert.equal((await speak("submitted")).steps.at(-1)?.pending, 0);
  await assert.rejects(speak("completed"), /播报/);
});
test("exclusive actions preserve accounting and sorted dispatch", async () => {
  const p = starter("producer"),
    q = structuredClone(p);
  q.id = "org.sample.next";
  const event = { kind: "chat", role: "moderator", content: "留片" };
  const out = await rehearseFlow([p, q], {
    sender: { policy: { priority: 1, exclusive: true } },
    receiver: { policy: { priority: 2, exclusive: true } },
    steps: [
      {
        at: 0,
        to: "both",
        event,
        expect: {
          outcomes: ["queued", "conflict"],
          queue: [{ actor: "receiver" }],
        },
      },
    ],
  });
  assert.equal(out.steps[0].pending, 1);
});
test("behavior reports are bound to exact artifacts, signed package, fixtures and SDK code", async (t) => {
  const root = tmp(t),
    project = join(root, "starter"),
    key = join(root, "author.pem"),
    pkg = join(root, "test.dhplugin");
  const report = join(root, "audit.json"),
    fixture = join(project, "replay.json");
  cli("init", "clipdesk", "org.demo.preview", "Author", project);
  cli("keygen", key);
  cli("build", join(project, "manifest.json"), pkg, key);
  const audit = await auditArtifact(pkg, fixture);
  assert.equal(audit.behavior, "verified");
  assert(audit.signed && audit.checks > 0 && audit.sdkSha256.length === 64);
  assert.deepEqual(
    JSON.parse(cli("audit", pkg, fixture, "--report", report)),
    audit,
  );
  assert.deepEqual(
    JSON.parse(cli("audit", pkg, fixture, "--verify", report)),
    audit,
  );
  writeFileSync(fixture, readFileSync(fixture, "utf8") + "\n");
  assert.notEqual(
    (await auditArtifact(pkg, fixture)).fixtureSha256,
    audit.fixtureSha256,
  );
  assert.notEqual(
    spawnSync(process.execPath, [
      bundle("./pack.mjs"),
      "audit",
      pkg,
      fixture,
      "--verify",
      report,
    ]).status,
    0,
  );
  assert(!JSON.stringify(audit).includes("主播标记"));
});
test("reviewing Wasm never executes an unknown module or accepts a static check as evidence", async (t) => {
  const root = tmp(t),
    path = bundle("./examples/questions.dhplugin"),
    file = join(root, "test.json");
  writeFileSync(
    file,
    JSON.stringify({
      events: [
        { kind: "chat", content: "提问", expect: { applied: ["unreachable"] } },
      ],
    }),
  );
  const row = await auditArtifact(path, file);
  assert.equal(row.behavior, "manual");
  assert(!Object.hasOwn(row, "resultSha256"));
  await assert.rejects(auditArtifact(path, file, { allowWasm: true }));
});
test("migration rehearsal never mutates old records and a broken default can be repaired", async () => {
  const next = starter("rundown"),
    old = structuredClone(next),
    fixture = starter("rundown-state");
  old.version = "0.9.0";
  old.program.data.version = 1;
  delete old.program.data.migrations;
  const raw = JSON.stringify(fixture);
  const result = await simulateMigration(old, next, fixture);
  assert(
    result.removed.includes("tasks") &&
      result.added.includes("items") &&
      result.checks,
  );
  assert.equal(raw, JSON.stringify(fixture));
  await assert.rejects(
    simulateMigration(old, next, starter("rundown-migration-failure")),
  );
  const previous = load("./examples/focus.json"),
    fixed = { ...structuredClone(previous), version: "1.2.0" };
  previous.program.fields[1].default = previous.program.fields[0].default;
  const host = "0.5.4";
  assert.equal((await diagnose(previous, { host })).ok, false);
  const upgrade = await diagnose(fixed, { host, previous });
  assert(upgrade.ok && upgrade.upgrade?.invalidDefaults);
  assert.deepEqual(upgrade.upgrade.retained, []);
  previous.publisher = { key: "old", signature: "bad" };
  assert.equal((await diagnose(fixed, { host, previous })).code, "SIGNATURE");
});
test("website and desktop use feature-aware floors and the same human phrases", () => {
  const relay = starter("relay"),
    timer = starter("stageclock");
  assert.equal(minimumDesktop(relay, relay.program.demo), "0.5.3");
  assert.equal(minimumDesktop(null, [{ kind: "like" }], false), "0.5.3");
  assert.equal(
    minimumDesktop(timer, [{ kind: "button", content: "short" }], false),
    "0.5.4",
  );
  assert.equal(minimumDesktop(null, [{ kind: "chat" }], false), "0.5.1");
  assert.equal(minimumDesktop(null, [{ kind: "history" }], false), "0.5.4");
  const text = "排队 选题 礼物目标 房管切场景 弹幕抽选 剪辑标记 签到 专注";
  for (const q of [...suggestedTasks, "番茄钟", "抽奖", "我想收集弹幕选题"])
    assert(matchesSearch(text, q), q);
});
test("a time-bound transfer can only create another request, never start a replay", async () => {
  const p = starter("clipdesk"),
    files = [starter("producer"), p];
  const fixture = {
    steps: [
      { at: 5, event: { kind: "button", content: "send" } },
      {
        at: 12,
        forward: { reference: "request-1", rule: "selected" },
        expect: {
          queue: [{ effect: "marker", original: 5 }],
          data: { sender: { state: "accepted" } },
        },
      },
    ],
  };
  await rehearseFlow(files, fixture);
  const r = p.program.rules.find((x: { id: string }) => x.id === "selected");
  r.clip.before = 601;
  assert(!(await diagnose(p, { host: "0.5.4" })).ok);
  r.clip.before = 20;
  r.effect = "save_replay";
  assert(!(await diagnose(p, { host: "0.5.4" })).ok);
});
test("empty selectors do not certify a demo, while an empty applied list is an assertion", async (t) => {
  const root = tmp(t),
    path = join(root, "sample.dhplugin"),
    fixture = join(root, "replay.json"),
    proof = join(root, "audit.json");
  const manifest = starter("producer");
  const scenario: {
    events: {
      kind: string;
      content: string;
      expect: import("./types.js").ReplayCheck;
    }[];
  } = {
    events: [
      { kind: "chat", content: "hello", expect: { metrics: {} } },
      { kind: "chat", content: "hello", expect: { data: {}, absent: [] } },
    ],
  };
  const write = () => {
    manifest.program.demo = scenario;
    writeFileSync(path, JSON.stringify(normalize(manifest)));
    writeFileSync(join(root, "manifest.json"), JSON.stringify(manifest));
    writeFileSync(fixture, JSON.stringify(scenario));
  };
  write();
  const report = await auditArtifact(path, fixture);
  assert.equal(report.checks, 0);
  assert.equal(report.behavior, "no_assertions");
  assert.equal((await inspectProject(root)).checks, 0);
  assert.equal((await diagnose(manifest, { host: "0.5.4" })).demo?.checks, 0);
  cli("audit", path, fixture, "--report", proof);
  const verify = spawnSync(
    process.execPath,
    [bundle("./pack.mjs"), "audit", path, fixture, "--verify", proof],
    { encoding: "utf8" },
  );
  assert.notEqual(verify.status, 0);
  assert.match(verify.stderr, /断言/);
  scenario.events[0].expect.applied = [];
  scenario.events[1].expect.connected = true;
  write();
  assert.equal((await auditArtifact(path, fixture)).checks, 2);
  assert.equal((await inspectProject(root)).checks, 2);
  assert.equal((await diagnose(manifest, { host: "0.5.4" })).demo?.checks, 2);
});
test("flow distinguishes empty objects from non-objects and never ignores a second operation", async () => {
  const files = [starter("producer"), starter("clipdesk")];
  const run = (step: Record<string, unknown>) =>
    rehearseFlow(files, { steps: [{ at: 0, ...step }] });
  await assert.rejects(run({ resolve: {} }), /reference/);
  await assert.rejects(
    run({ resolve: { reference: "request-404", result: "ok" } }),
    /模拟结果/,
  );
  await assert.rejects(run({ forward: { reference: "request-404" } }), /rule/);
  await assert.rejects(run({ event: null }), /event/);
  await assert.rejects(
    rehearseFlow(files, {
      sender: { policy: 42 },
      steps: [{ at: 0, wait: true }],
    }),
    /policy/,
  );
  const missing = await run({
    resolve: { reference: "request-404", result: "completed" },
  });
  assert.deepEqual(missing.steps[0].outcomes, ["missing"]);
  await assert.rejects(
    run({ wait: true, expect: { pending: {} } }),
    /expect.pending/,
  );
  await assert.rejects(
    run({ wait: true, expect: { data: {} } }),
    /expect.data/,
  );
  await assert.rejects(
    run({ wait: true, expect: { queue: {} } }),
    /expect.queue/,
  );
  await assert.rejects(
    run({ wait: true, event: { kind: "button", content: "send" } }),
    /一种操作/,
  );
  assert.equal(
    (await run({ wait: true, expect: { queue: [], pending: 0, matched: {} } }))
      .checks,
    1,
  );
});
test("the signed question board needs meaningful assertions in a review report", async (t) => {
  const path = bundle("../market/packages/qboard.dhplugin"),
    fixture = bundle("../market/replays/io.github.libra-co.qboard.json");
  const root = tmp(t),
    proof = join(root, "checked.json");
  const stage = await auditArtifact(path, fixture);
  assert.equal(stage.behavior, "manual");
  assert.equal(
    stage.digest,
    "d6f1d6d1ea251c87b86587d1280a4aead930d4925a2b2778c4ddd8e83c38fe10",
    "review the new qboard package before allowing Wasm",
  );
  const run = await auditArtifact(path, fixture, { allowWasm: true });
  const script: import("./types.js").Scenario = JSON.parse(
    readFileSync(fixture, "utf8"),
  );
  assert.equal(
    run.behavior,
    script.events.some((e) => e.expect) ? "verified" : "no_assertions",
  );
  const last = script.events.at(-1);
  assert(last);
  last.expect = {
    reason: "duplicate",
    metrics: { answered: 1 },
    data: { q0: "两人访谈用什么麦克风？", q1: "如何接入调音台？" },
  };
  writeFileSync(proof, JSON.stringify(script));
  assert.equal(
    (await auditArtifact(path, proof, { allowWasm: true })).behavior,
    "verified",
  );
  assert(last.expect.metrics);
  last.expect.metrics.answered = 2;
  writeFileSync(proof, JSON.stringify(script));
  await assert.rejects(auditArtifact(path, proof, { allowWasm: true }), /15/);
});
test("the title limit counts Unicode and template text before committing a handoff", async () => {
  const p = starter("producer"),
    q = starter("clipdesk");
  const selected = q.program.rules.find(
    (r: { id: string }) => r.id === "selected",
  );
  selected.text = "标题{input}";
  const title = "🎥".repeat(158);
  const preview = (input: string) =>
    simulate(q, { events: [{ kind: "button", content: "selected", input }] });
  assert.equal(preview(title).effects[0].text, "标题" + title);
  assert.throws(() => preview(title + "尾"), /剪辑标记.*160/);
  assert.throws(() => preview(title + "长标题"), /剪辑标记.*160/);
  p.program.rules.find((r: { id: string }) => r.id === "send").text =
    title + "尾";
  await rehearseFlow([p, q], {
    steps: [
      { at: 0, event: { kind: "button", content: "send" } },
      {
        at: 1,
        forward: { reference: "request-1", rule: "selected" },
        expect: { pending: 1, outcomes: ["rejected"] },
      },
      {
        at: 2,
        forward: { reference: "request-1", rule: "idea" },
        expect: { pending: 1, queue: [{ effect: "task" }] },
      },
    ],
  });
});
test("a private completion never claims a timestamp or a recording", async () => {
  const p = starter("clipdesk");
  const receipt = (rule: string, status: string) => ({
    kind: "receipt",
    content: status,
    details: { rule, status, reference: "demo" },
  });
  const withAll = simulate(p, {
    events: [
      receipt("now", "queued"),
      receipt("replay", "failed"),
      receipt("idea", "completed"),
      { kind: "receipt", content: "ignored" },
    ],
  });
  assert(withAll.cards[0].panel);
  const b = withAll.cards[0].panel.blocks;
  assert.equal(b[0].indicator, "queued");
  assert.equal(b[1].indicator, "failed");
  assert.equal(b[5].text, "completed");
  for (const [id, source] of [
    ["now", "replay"],
    ["on_replay", "on_now"],
    ["on_idea", "absent"],
    ["on_now", ""],
  ]) {
    const bad = structuredClone(p);
    bad.program.rules.find((r: { id: string }) => r.id === id).receipt_for =
      source;
    assert(!(await diagnose(bad, { host: "0.5.4" })).ok);
  }
});
test("daily keyword stats are isolated from normal history rules and repeated runs replace the same snapshot", async () => {
  const p = starter("loyalty");
  const [ordinary, daily] = p.program.demo.events;
  const simulateWith = (events: unknown[]) =>
    simulate(p, { events }, { trace: true });
  const report = simulateWith([ordinary, daily, daily]);
  assert.deepEqual(
    report.trace.map((row) => row.applied),
    [ordinary, daily, daily].map((e) => e.expect.applied),
  );
  assert(report.cards[0].panel?.blocks[1].rows);
  assert.equal(report.cards[0].panel.blocks[1].rows.length, 2);
  assert.match(report.cards[0].panel.blocks[1].rows[0].detail, /6 分/);
  const q = starter("producer");
  q.program.rules[0].daily_keyword = true;
  assert(!(await diagnose(q, { host: "0.5.4" })).ok);
});
