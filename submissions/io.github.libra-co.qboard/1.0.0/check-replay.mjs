// Check the CLI's JSON output for this release, without importing the SDK.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { trace, cards, data, effects } = JSON.parse(readFileSync(0, "utf8"));
assert.deepEqual(
  trace.map(({ applied }) => applied.join(",")),
  [
    "open",
    "",
    "join",
    "extra",
    "join",
    "",
    "pause",
    "",
    "manual",
    "later",
    "done",
    "skip",
    "resume",
    "join",
    "",
  ],
);
assert.ok(trace.at(-1).skipped.some(({ reason }) => reason === "duplicate"));
assert.equal(data.paused, false);
assert.equal(data.q0, "两人访谈用什么麦克风？");
assert.equal(data.q1, "如何接入调音台？");
assert.notEqual(data.u0, data.u1);
assert.equal(data.state, "收题中 · 2/8 · 口令「提问」");
assert.deepEqual(
  Object.keys(data)
    .filter((k) => /^[qu][0-9]+$/.test(k))
    .sort(),
  ["q0", "q1", "u0", "u1"],
);
assert.equal(cards.find((c) => c.id === "answered").value, 1);
const overlay = cards.find((c) => c.id === "queue").overlay;
assert.equal(overlay.blocks.length, 1);
const [counter] = overlay.blocks;
assert.equal(counter.kind, "value");
assert.equal(counter.label, "本场已答");
assert.equal(counter.value, 1);
for (const value of [data.q0, data.q1, data.u0, data.u1]) {
  assert.ok(!JSON.stringify(overlay).includes(value));
}
assert.deepEqual(effects, []);
console.log("15 条事件 · 待答 2 · 已答 1 · 公开面板仅含已答计数 · 无外部动作");
