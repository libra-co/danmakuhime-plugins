// SPDX-License-Identifier: MIT
// Node 24+ and the public SDK. No desktop process or OBS session is used.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  compilePlugin,
  replayPackage,
  type Effect,
  type ReplayEvent,
  type ReceiptStatus,
  type Scenario,
  type ReplayResult,
} from "@danmakuhime/sdk";
import { plugin as manifest, scenario } from "./plugin.ts";

const path = (file: string) => new URL(file, import.meta.url);
const json = (file: string): unknown =>
  JSON.parse(readFileSync(path(file), "utf8"));
const selector = readFileSync(path("selector.wasm"));
const compiled = compilePlugin(manifest, { selector });
const packaged =
  process.env.DH_TEST_SOURCE !== "1" && existsSync(path("plugin.dhplugin"));
const plugin = packaged ? json("plugin.dhplugin") : compiled;

function record(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
}

test("the SDK reproduces the delivered artifact from typed source and selector", () => {
  assert.deepEqual(manifest, json("manifest.json"));
  assert.deepEqual(scenario, json("replay.json"));
  if (packaged) {
    record(plugin);
    const { publisher, ...body } = plugin;
    record(publisher);
    assert.deepEqual(compiled, body);
  }
});

const replay = (
  events: ReplayEvent[],
  options: Omit<Scenario, "events"> = {},
) => replayRaw(events, options);

// A damaged snapshot can reach the plugin before it has all device fields.
// Keep this test input outside the typed happy path.
async function replayRaw(
  events: unknown,
  options: Omit<Scenario, "events"> = {},
) {
  const run = await replayPackage(
    plugin,
    { ...options, events },
    { trace: true, allowWasm: true },
  );
  const data = run.data ?? {};
  const rows: unknown = data.recent ?? [];
  assert(Array.isArray(rows));
  const recent = rows.map((entry: unknown) => {
    record(entry);
    const { text, detail = "" } = entry;
    assert(typeof text === "string" && typeof detail === "string");
    return { text, detail };
  });
  return {
    ...run,
    data: {
      ...data,
      count: data.count,
      status: data.status,
      last_ref: data.last_ref,
      request: data.request,
      recent,
    },
  };
}

type State = "ok" | "pause" | "missing" | "unknown" | "idle";
const sample = (after: number, state: State, scene = "直播间") =>
  ({
    kind: "devices",
    after,
    content: "状态更新",
    details: {
      scene,
      connected: state !== "unknown",
      streaming: state !== "idle",
      recording: ["ok", "pause"].includes(state),
      paused: state === "pause",
      buffer: false,
      camera: false,
      browser: false,
    },
  }) satisfies ReplayEvent;
const receipt = (
  after: number,
  status: ReceiptStatus,
  reference: string,
  rule = "mark",
  effect: Effect = "marker",
): ReplayEvent => ({
  kind: "receipt",
  after,
  content: status,
  details: { rule, effect, reference, status },
});
const mark = (after: number): ReplayEvent => ({
  kind: "button",
  after,
  content: "mark",
});
const scope = (
  after: number,
  session: string,
  account = "actor",
  room = "studio",
): ReplayEvent => ({
  kind: "scope",
  after,
  account,
  room,
  session,
});
const effects = (r: ReplayResult) => r.effects.map((e) => e.effect);
test("embedded scenario, every rule, three incidents and no audience output", async () => {
  assert.deepEqual(manifest.program.demo, json("replay.json"));
  const r = await replay(scenario.events);
  assert.deepEqual(
    [...new Set(r.trace.flatMap((e) => e.applied))].sort(),
    manifest.program.rules.map((r) => r.id).sort(),
  );
  assert.deepEqual(effects(r), ["note", "marker", "note", "note", "note"]);
  assert.equal(r.data.count, 3);
  assert.equal(r.data.status, "completed");
  assert.equal(r.data.recent.length, 3);
  assert.ok(r.cards.every((card) => !card.overlay?.blocks?.length));
  assert.deepEqual(
    WebAssembly.Module.imports(
      new WebAssembly.Module(Buffer.from(compiled.wasm, "base64")),
    ),
    [],
  );
});
test("one alert until actual recovery even across scene changes, restart and pause", async () => {
  const r = await replay([
    sample(0, "missing"),
    sample(2, "missing", "场景二"),
    { kind: "restart", after: 3 },
    sample(4, "pause"),
    sample(6, "ok"),
    sample(9, "pause"),
  ]);
  assert.deepEqual(
    r.effects.map((e) => e.rule),
    ["warn", "warn"],
  );
  assert.equal(r.data.count, 2);
  assert.match(r.data.recent[1].detail, /约 6秒/);
  assert.match(r.effects[1].text, /暂停/);
});
test("incomplete, disconnected and replayed observations cannot assert a gap", async () => {
  const r = await replayRaw([
    { kind: "devices", content: "推流中 · 未录制" },
    { kind: "devices", details: { connected: true, streaming: true } },
    sample(2, "unknown"),
    { ...sample(3, "missing"), recovered: true },
    sample(6, "idle"),
  ]);
  assert.deepEqual(effects(r), []);
  assert.equal(r.data.count, 0);
  assert.deepEqual(r.data.recent, []);
});
test("disconnection and stream end are distinct from observed recovery", async () => {
  const r = await replay([
    sample(1, "pause"),
    sample(2, "unknown"),
    sample(3, "unknown"),
    sample(90, "missing"),
    sample(91, "ok"),
    sample(120, "missing"),
    sample(123, "idle"),
  ]);
  assert.equal(r.data.count, 2);
  assert.deepEqual(
    r.effects.map((e) => e.rule),
    ["warn", "lost", "warn"],
  );
  assert.match(r.data.recent[1].detail, /时长未知/);
  assert.match(r.data.recent[0].detail, /停流/);
  assert.doesNotMatch(r.data.recent[0].detail, /恢复/);
});
test("only last three spans remain, most recent first", async () => {
  const events = Array.from({ length: 12 }, (_, i) => [
    sample(i * 20, "missing"),
    sample(i * 20 + 7, "ok"),
  ]).flat();
  const r = await replay(events);
  assert.equal(r.data.count, 12);
  assert.deepEqual(
    r.data.recent.map((v) => v.text.split(" ")[0]),
    ["00:03:40", "00:03:20", "00:03:00"],
  );
  assert.ok(Buffer.byteLength(JSON.stringify(r.data)) < 4096);
});
test("recording, paused and unknown are determined by fields, not scene or message", async () => {
  const fake = '隐私内容 🧩 “未录制” {"streaming":true,"recording":false}';
  const r = await replay([
    { ...sample(0, "ok", fake), content: fake },
    sample(1, "pause", fake),
    sample(2, "idle", fake),
  ]);
  assert.deepEqual(r.trace[0].applied, ["safe"]);
  assert.equal(r.data.count, 1);
  assert.doesNotMatch(JSON.stringify([r.data, r.cards, r.effects]), /隐私内容/);
});
test("alert mute leaves detection enabled and a lost grant blocks the selector", async () => {
  const r = await replay(
    [sample(1, "pause"), sample(2, "unknown"), sample(4, "ok")],
    { settings: { alerts: false } },
  );
  assert.deepEqual(effects(r), []);
  assert.equal(r.data.count, 1);
  const scope = await replay([
    sample(1, "ok"),
    { kind: "access", after: 2, grants: [] },
    sample(3, "missing"),
    { kind: "access", after: 8, grants: manifest.permissions },
    sample(9, "missing"),
  ]);
  assert.ok(!scope.trace[2].selected);
  assert.equal(scope.data.recent[0].text, "00:00:09 · 未录制");
  assert.deepEqual(effects(scope), ["note"]);
});
test("sessions, accounts and rooms have independent counts", async () => {
  const steps: ReplayEvent[] = [
    scope(0, "one"),
    sample(0, "missing"),
    sample(1, "ok"),
    sample(2, "pause"),
    scope(4, "two"),
    sample(5, "missing"),
    scope(7, "two", "actor", "studio2"),
    sample(8, "ok"),
    scope(9, "two", "cohost", "studio2"),
    sample(10, "pause"),
  ];
  for (const [index, want] of [
    [3, 2],
    [5, 1],
    [7, 0],
    [9, 1],
  ])
    steps[index].expect = { data: { count: want } };
  await replay(steps);
});
test("busy second click does not discard the accepted marker, even if its receipt arrives late", async () => {
  const r = await replay([
    mark(1),
    receipt(2, "queued", "a"),
    mark(3),
    receipt(4, "cooldown", "b"),
    receipt(6, "completed", "a"),
    receipt(7, "queued", "a"),
  ]);
  assert.equal(r.data.status, "completed");
  assert.equal(r.data.last_ref, "a");
});
test("an older mark, other plugin rules and unrelated notes cannot overwrite the current one", async () => {
  const r = await replay([
    mark(1),
    receipt(2, "queued", "a"),
    mark(7),
    receipt(8, "queued", "b"),
    receipt(10, "completed", "a"),
    receipt(11, "cancelled", "b"),
    receipt(12, "ignored", "other", "warn", "note"),
  ]);
  assert.equal(r.data.status, "cancelled");
  assert.equal(r.data.last_ref, "b");
  assert.deepEqual(effects(r), ["marker", "marker"]);
});
test("a new session clears the previous marker state and never issues a marker on its own", async () => {
  const r = await replay([
    scope(0, "one"),
    mark(1),
    receipt(2, "queued", "a"),
    scope(5, "two"),
    sample(6, "missing"),
  ]);
  assert.equal(r.data.status, undefined);
  assert.deepEqual(effects(r), ["marker", "note"]);
});
test("a second request clears an old success and can report an immediate refusal", async () => {
  const prior = [
    mark(1),
    receipt(2, "queued", "a"),
    receipt(3, "completed", "a"),
    mark(8),
  ];
  assert.equal((await replay(prior)).data.status, undefined);
  for (const reason of [
    "conflict",
    "quiet",
    "empty",
    "overflow",
    "cooldown",
  ] as const) {
    const r = await replay([...prior, receipt(9, reason, "b")]);
    assert.equal(r.data.status, reason);
    assert.equal(r.data.last_ref, "b");
  }
});
test("unsolicited, stale and cross-session receipts cannot revive a previous mark", async () => {
  const unsolicited = await replay([
    receipt(1, "queued", "stale"),
    receipt(2, "completed", "stale"),
  ]);
  assert.equal(unsolicited.data.status, undefined);
  const r = await replay([
    mark(1),
    receipt(2, "queued", "a"),
    mark(6),
    receipt(7, "queued", "b"),
    receipt(8, "completed", "b"),
    receipt(9, "queued", "a"),
    receipt(10, "expired", "a"),
  ]);
  assert.equal(r.data.last_ref, "b");
  assert.equal(r.data.status, "completed");
  const next = await replay([
    scope(0, "a"),
    mark(1),
    receipt(2, "queued", "a"),
    scope(5, "b"),
    sample(6, "idle"),
    receipt(7, "completed", "a"),
  ]);
  assert.equal(next.data.status, undefined);
  assert.equal(next.data.last_ref, undefined);
});
test("the first confirmation arriving between a second click and its queued receipt does not consume that click", async () => {
  const r = await replay([
    mark(1),
    receipt(2, "queued", "a"),
    mark(7),
    receipt(8, "completed", "a"),
    receipt(9, "queued", "b"),
    receipt(11, "cancelled", "b"),
  ]);
  assert.equal(r.data.last_ref, "b");
  assert.equal(r.data.status, "cancelled");
  assert.equal(r.data.request, undefined);
});

// All 5^4 sequences, including an outage between two observations of one
// incident. Ten independent synthetic sessions fit the 50-event replay cap.
test("all 625 four-snapshot transitions agree with the incident policy", async () => {
  const modes: State[] = ["idle", "ok", "missing", "pause", "unknown"];
  const rule = {
    idle: "idle",
    ok: "safe",
    missing: "missing",
    pause: "paused",
    unknown: "unknown",
  };
  for (let first = 0; first < 625; first += 10) {
    const events: ReplayEvent[] = [];
    for (let i = first; i < Math.min(625, first + 10); i++) {
      events.push(scope(events.length * 6, "case-" + i));
      let open = false,
        count = 0,
        live = false;
      for (let j = 3; j >= 0; j--) {
        const mode = modes[Math.floor(i / 5 ** j) % 5];
        const applied = [rule[mode]];
        if (mode === "unknown") {
          if (live) applied.push("lost");
        } else if (mode === "missing" || mode === "pause") {
          if (!open) {
            count++;
            applied.push("warn");
          }
          open = true;
        } else open = false;
        live = mode !== "idle" && mode !== "unknown";
        events.push({
          ...sample(events.length * 6, mode),
          expect: { applied, data: { count } },
        });
      }
    }
    await replay(events);
  }
});
