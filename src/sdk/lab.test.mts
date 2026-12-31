import type { EditFixture } from "./fixtures.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyCatalog } from "./catalog.mjs";
import { normalize } from "./contract.mjs";
import { simulate } from "./replay.mjs";
import { replayPackage } from "./debug.mjs";
import { asScenario, desktopProject, desktopEvents } from "./scenario.mjs";
const json = (p: string) =>
  JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const project = () => json("./starter/rundown.json");
const demo = () => json("./starter/rundown-replay.json");
const scope = (account: string, room = "A", session = "1") => ({
  kind: "scope",
  account,
  room,
  session,
});
const button = (content: string, input?: string) => ({
  kind: "button",
  content,
  ...(input === undefined ? {} : { input }),
});
const edit = (op: string, row?: number) => ({
  kind: "list",
  panel: "desk",
  block: 0,
  op,
  row,
});
const replay = (events: unknown[]) => {
  const result = simulate(project(), { events }, { trace: true });
  const { data, scopes } = result;
  assert(data && scopes);
  return { ...result, data, scopes };
};

test("all advertised rehearsal expectations match the reviewed package bytes", async () => {
  const samples = json("./checkpoints.json");
  const catalog = await verifyCatalog(json("../market/catalog.json"));
  for (const item of catalog.items) {
    const p = item.package,
      record = samples[p.id];
    if (!record || record.digest !== item.digest) continue; // user may have a newer snapshot
    assert(record.summary);
    assert(
      /^(?:sdk\/(?:recipes|examples)\/replay|market\/replays\/[a-z0-9.-]+)\.json$/.test(
        record.fixture,
      ),
    );
    const input = json("../" + record.fixture);
    const run = await replayPackage(p, input, { allowWasm: true });
    assert.deepEqual(
      Object.fromEntries(
        run.cards.filter((c) => c.kind !== "panel").map((c) => [c.id, c.value]),
      ),
      record.metrics,
      p.id,
    );
    assert.deepEqual(
      run.effects.map((e) => e.effect),
      record.effects,
      p.id,
    );
    if (p.id === "io.github.libra-co.qboard") {
      assert(run.data);
      assert.equal(run.data.q0, "两人访谈用什么麦克风？");
      assert.equal(run.data.q1, "如何接入调音台？");
      const next = await replayPackage(p, [...input.events, button("done")], {
        allowWasm: true,
      });
      assert.equal(next.data?.q0, run.data.q1);
      assert.equal(next.cards[0].value, 2);
    }
  }
});

test("lists are private, bounded and reversible, and disabled controls are enforced", () => {
  const p = project(),
    s = demo();
  const run = simulate(p, s);
  assert.deepEqual(run, simulate(p, s.events));
  assert(run.data);
  assert.deepEqual(run.data.items, [
    "介绍今晚主题",
    "确认麦克风音量",
    "回答观众问题",
  ]);
  const card = run.cards[0];
  assert(card.panel && !card.overlay);
  assert.equal(card.panel.blocks[0].undo, false);
  assert.equal(card.panel.blocks[3].disabled, true);
  const blocked = replay([button("pause"), button("add", "不能添加")]);
  assert.equal(blocked.trace[1].reason, "ignored");
  assert.equal(blocked.cards[0].panel?.blocks[1].disabled, true);
  assert.equal(blocked.cards[0].panel?.blocks[3].disabled, undefined);
  assert(!blocked.data.items);
  const added = button("add", "甲");
  const empty = replay([added, edit("remove", 0)]);
  assert.equal(empty.cards[0].panel?.blocks[0].undo, true);
  for (const before of [
    added,
    { kind: "restart" },
    scope("B"),
    { kind: "access", grants: p.permissions },
  ]) {
    assert.throws(
      () => replay([added, edit("remove", 0), before, edit("undo")]),
      /第 4 条/,
    );
  }
  assert.throws(() => replay([added, edit("up", 0)]), /第 2 条/);
  const full = replay(Array(33).fill(added));
  assert(Array.isArray(full.data.items));
  assert.equal(full.data.items.length, 32);
  assert.equal(full.trace[32].reason, "ignored");
  assert.equal(full.cards[0].panel?.blocks[1].disabled, true);
  assert.throws(() => replay([edit("remove", 10)]), /第 1 条/);
  const list = project();
  list.program.rules[0].write.key = "other";
  assert.throws(() => normalize(list));
});

test("desktop project retains simulated inputs separately from the old events-only export", () => {
  const s = {
    events: [button("add", "补题")],
    settings: { can_add: true },
    grants: project().permissions,
  };
  assert.deepEqual(desktopProject({ ...s, unrelated: "excluded" }), s);
  assert.deepEqual(desktopEvents(s), { events: s.events, hasOptions: true });
  assert.deepEqual(desktopProject(s.events), { events: s.events });
  assert.throws(() => desktopProject([{ kind: "chat", extra: "unexpected" }]));
});

test("postconditions expose the first failing assertion even without trace output", () => {
  const p = project(),
    s = json("./starter/rundown-state.json");
  const got = simulate(p, s);
  assert(Array.isArray(got.data?.items));
  assert.equal(got.data.items.length, 3);
  assert.equal(got.trace, undefined);
  s.events[11].expect.data.items = ["错误预期"];
  assert.throws(() => simulate(p, s), /第 12 条.*expect.data.items/);
  assert.throws(
    () => simulate(p, json("./starter/rundown-migration-failure.json")),
    /第 1 条.*迁移/,
  );
  assert.throws(
    () => replay([{ ...button("pause"), expect: { unknown: "wrong" } }]),
    /expect/,
  );
  assert.throws(
    () => replay([{ ...button("pause"), expect: { data: { absent: null } } }]),
    /expect.data.absent/,
  );
  const count = json("./recipes/votegrid.json"),
    msg = {
      kind: "chat",
      content: "outside",
      expect: { metrics: { [count.program.widgets[0].id]: 0 } },
    };
  simulate(count, [msg]);
  assert.throws(
    () => simulate(count, [{ ...msg, expect: { metrics: { wrong: 0 } } }]),
    /expect.metrics.wrong/,
  );
});

test("recovered credits advance metrics without live actions and anonymous slots stay synthetic", () => {
  const r = simulate(json("./examples/goal.json"), [
    {
      kind: "gift",
      cents: 10000,
      recovered: true,
      expect: { metrics: { fund: 10000 }, applied: [], reason: "recovered" },
    },
  ]);
  assert.deepEqual(r.effects, []);
  const s = simulate(json("./examples/draw.json"), {
    grants: ["chat", "identity", "storage", "widgets"],
    events: ["A", "B"].map((viewer) => ({
      kind: "chat",
      content: "我参加",
      viewer,
    })),
  });
  assert.deepEqual(
    s.cards[0].top.map((v) => v.name),
    ["演练观众 1", "演练观众 2"],
  );
});

test("forms reject invalid input before selection and cleared lists can be used again", () => {
  for (const input of ["", "  ", "\nnext", "x".repeat(257)])
    assert.throws(() => replay([button("add", input)]), /第 1 条.*input/);
  const s = (items: unknown) => ({
    ...scope("A"),
    seed: { version: 2, values: { items } },
  });
  assert.deepEqual(replay([s(null), button("add", "恢复")]).data.items, [
    "恢复",
  ]);
  for (const items of ["旧值", "x".repeat(60), false, {}]) {
    const r = replay([s(items), button("add", "不应覆盖")]);
    assert.equal(r.cards[0].panel?.blocks[0].invalid, true);
    assert.equal(r.cards[0].panel?.blocks[1].disabled, true);
    assert.deepEqual(r.data.items, items);
    assert.equal(r.trace[1].reason, "ignored");
  }
});

test("new features require a current format, minimum version and explicit permissions", () => {
  for (const change of [
    (p) => (p.requires = ">=0.5.1"),
    (p) => (p.requires = "*"),
    (p) => (p.api = 2),
    (p) => (p.program.panels[0].blocks[0].public = true),
    (p) => (p.program.panels[0].blocks[0].actions = ["undo"]),
    (p) => (p.program.panels[0].blocks[0].actions = ["up", "up"]),
    (p) => (p.program.panels[0].blocks[2].actions = ["remove"]),
    (p) => p.permissions.splice(p.permissions.indexOf("controls"), 1),
    (p) => (p.program.rules[0].disabled_when = { key: "paused" }),
  ] satisfies EditFixture[]) {
    const p = project();
    change(p);
    assert.throws(() => normalize(p));
  }
});

test("data survives simulated restarts within one room and migration failures stop the run", () => {
  const s = json("./starter/rundown-state.json");
  const out = replay(s.events);
  assert.equal(out.trace[3].reason, "offline");
  assert.equal(out.trace[6].reason, "permission");
  assert.equal(out.scopes.length, 3);
  assert.deepEqual(out.data.items, [
    "换场后补充",
    "从旧版本迁入的安排",
    "核对今天的流程",
  ]);
  assert(!Object.hasOwn(out.data, "legacy"));
  assert.deepEqual(
    Object.keys(replay([...s.events, scope("乙", "一号间")]).data),
    [],
  );
  assert.throws(() => replay([...s.events, s.events[0]]), /第 15 条/);
  s.events[0].seed.values.items = ["已存在"];
  assert.throws(() => replay(s.events), /第 1 条.*迁移/);
  assert.throws(
    () => replay([{ ...scope("甲"), seed: { version: 3, values: {} } }]),
    /第 1 条/,
  );
  assert.throws(
    () =>
      replay([
        {
          ...scope("甲"),
          seed: { version: 1, values: { tasks: ["甲".repeat(5000)] } },
        },
      ]),
    /配额/,
  );
  assert.throws(() => replay([{ kind: "access", grants: ["obs"] }]), /第 1 条/);
  assert.deepEqual(replay([button("add", "新演练")]).data.items, ["新演练"]);
});

test("reconnect, duplicate transitions, restart and scope switch never revive an old source grant", async () => {
  const grant = { kind: "access", sources: ["twitch/a"] };
  const extra = {
    kind: "source_chat",
    source: "a",
    platform: "twitch",
    content: "提问 已重新授权",
  };
  const lost = { kind: "disconnect", event_id: "lost-1" };
  const events = [
    grant,
    lost,
    { kind: "connect", event_id: "back-1" },
    lost,
    extra,
    grant,
    button("resume"),
    extra,
    { kind: "restart" },
    extra,
    grant,
    scope("next"),
    extra,
  ];
  const r = await replayPackage(
    json("../market/packages/qboard.dhplugin"),
    { events },
    { allowWasm: true, trace: true },
  );
  assert.equal(r.trace[3].connected, true);
  assert.equal(r.trace[3].reason, "duplicate");
  for (const i of [4, 9, 12]) assert.equal(r.trace[i].reason, "source");
  assert.deepEqual(r.trace[7].applied, ["extra"]);
  assert(r.data);
  assert.deepEqual(Object.keys(r.data), []);
  for (const sources of [
    ["twitch"],
    ["twitch/a", "twitch/a"],
    ["example/room"],
    ["youtube/ "],
  ]) {
    assert.throws(() => asScenario([{ kind: "access", sources }]), /sources/);
  }
});
