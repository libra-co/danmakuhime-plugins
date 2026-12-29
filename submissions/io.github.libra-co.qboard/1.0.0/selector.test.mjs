// Unit tests for the bundled selector only. Host and SDK replay are tested separately.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const bytes = readFileSync(new URL("./selector.wasm", import.meta.url));
const module = new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(module), []);
const encode = new TextEncoder(),
  decode = new TextDecoder("utf-8", { fatal: true });
const fixture = JSON.parse(
  readFileSync(new URL("./replay.json", import.meta.url)),
);
const config = JSON.parse(
  readFileSync(new URL("./manifest.json", import.meta.url)),
);
function board(prefix = "提问") {
  const { memory, input, on_event } = new WebAssembly.Instance(module).exports;
  const start = input(),
    view = new Uint8Array(memory.buffer);
  assert.ok(
    start >= 0 && start + 49152 <= view.length && view.length <= 4194304,
  );
  const data = {};
  let seq = 0;
  const send = (e) => {
    // Standalone ABI fixture. The host decides permissions, duplicate delivery and cooldowns.
    const event = {
      kind: "chat",
      content: "",
      time: 1727971200 + seq,
      viewer: "one",
      room: "r",
      session: "s",
      count: 1,
      cents: 0,
      event_id: String(seq++),
      recovered: false,
      ...e,
    };
    const raw = encode.encode(
      JSON.stringify({ data, event, settings: { prefix } }),
    );
    assert.ok(raw.length <= 49152);
    view.set(raw, start);
    const val = BigInt.asUintN(64, on_event(0, raw.length, 0));
    if (!val) return null;
    const p = Number(val >> 32n),
      n = Number(val & 0xffffffffn);
    assert.ok(p + n <= view.length && n > 0 && n <= 16384);
    const { rules, data: patch } = JSON.parse(
      decode.decode(view.subarray(p, p + n)),
    );
    assert.equal(rules.length, 1);
    const r = config.program.rules.find((r) => r.id === rules[0]);
    assert.equal(r?.on, event.kind);
    if (r.on === "button") assert.equal(r.id, event.content);
    const keys = [...Object.keys(patch.put), ...patch.remove];
    assert.equal(keys.length, new Set(keys).size);
    assert.ok(keys.length <= 32);
    for (const k of patch.remove) delete data[k];
    Object.assign(data, patch.put);
    if (r.write) data[r.write.key] = r.write.value;
    assert.ok(
      encode.encode(JSON.stringify(data)).length <= config.program.data.quota,
    );
    return r.id;
  };
  return {
    data,
    send,
    button: (content, input) => send({ kind: "button", content, input }),
    ask: (viewer, content, rest = {}) => send({ viewer, content, ...rest }),
  };
}
test("only opt-in messages, one position per viewer, FIFO and source identity", () => {
  const { data, ask, button } = board();
  assert.equal(button("done"), null);
  for (const t of [
    "你好",
    "提问",
    "提问  ",
    "提问题",
    "不想提问 什么",
    "提问：",
  ])
    assert.equal(ask("one", t), null);
  assert.equal(ask("one", "提问：先来"), "join");
  assert.equal(ask("two", "提问: 第二"), "join");
  assert.equal(ask("one", " 提问　改题  "), "join");
  assert.equal(ask("one", "提问 改题"), null);
  assert.deepEqual([data.q0, data.q1], ["改题", "第二"]);
  assert.equal(button("later"), "later");
  assert.equal(data.q0, "第二");
  assert.equal(button("done"), "done");
  assert.equal(data.q0, "改题");
  assert.equal(button("skip"), "skip");
  assert.ok(!("q0" in data) && !("u0" in data));
  assert.equal(ask("two", "提问 过期", { recovered: true }), null);
  assert.equal(ask(undefined, "提问 未授权"), null);
});
test("the provided scenario ends on the two expected questions", () => {
  const { send, data } = board();
  let done = 0;
  // The public host scopes viewers to their channel, and deduplicates event IDs.
  for (const e of fixture.events.slice(0, -1)) {
    const v = e.source ? { ...e, viewer: e.source + "-" + e.viewer } : e;
    if (send(v) === "done") done++;
  }
  assert.equal(done, 1);
  assert.equal(data.q0, "两人访谈用什么麦克风？");
  assert.equal(data.q1, "如何接入调音台？");
  assert.equal(data.q2, undefined);
});
test("pause, add manually, rotate, clear with safeguard, end and reconnect", () => {
  const { button, ask, send, data } = board();
  ask("a", "提问 测试");
  assert.equal(button("clear"), null);
  button("pause");
  assert.equal(ask("b", "提问 B"), null);
  assert.equal(button("manual", "补题"), "manual");
  assert.equal(data.q1, "补题");
  assert.equal(button("clear"), "clear");
  assert.ok(data.paused && !data.q0 && !data.q1);
  button("resume");
  ask("a", "提问 首场");
  ask("b", "提问 次场", { session: "s2" });
  assert.equal(data.q0, "次场");
  assert.equal(data.q1, undefined);
  send({ kind: "stop", session: "s2" });
  assert.ok(!data.q0 && data.paused);
  send({ kind: "start", session: "s2" });
  assert.ok(!data.paused);
  send({ kind: "disconnect" });
  assert.ok(!data.q0);
});
test("the ninth viewer cannot displace anyone, edits still work; text is bounded", () => {
  const { ask, button, data } = board("QA");
  for (let i = 0; i < 8; i++)
    assert.equal(ask(String(i), "QA " + i + "🐝".repeat(100)), "join");
  assert.equal([...data.q7].length, 80);
  assert.equal(ask("9", "QA 收不到"), null);
  assert.equal(button("manual", "第九个"), null);
  assert.equal(ask("2", "QA 改题"), "join");
  assert.equal(data.q2, "改题");
  assert.equal(button("done"), "done");
  assert.equal(ask("9", "QA 轮到了"), "join");
  assert.equal(data.q7, "轮到了");
});
test("quote, braces and emoji stay inert in both directions", () => {
  const { button, ask, data } = board();
  const t = '中文💬 "viewer":"x", "paused":true, } ] \\ {input}';
  assert.equal(ask("one", "提问 " + t), "join");
  assert.equal(button("manual", t), "manual");
  assert.deepEqual([data.q0, data.q1, data.paused], [t, t, false]);
  button("done");
  assert.equal(data.q0, t);
  assert.equal(ask("one", "提问 " + "🐾".repeat(79) + '"余'), "join");
  assert.equal(data.q1, "🐾".repeat(79) + '"');
});
