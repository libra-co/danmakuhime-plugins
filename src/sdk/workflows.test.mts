import type { EditFixture } from "./fixtures.js";
import test from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "./diagnose.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { inputs, effects, permissions, normalize } from "./contract.mjs";
import { hostRange, supportsHost } from "./versions.mjs";
import { simulate } from "./replay.mjs";

const load = (file: string) =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const manifest = (name: string) => load("starter/" + name + ".json");
const run = (...args: string[]) =>
  spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./pack.mjs", import.meta.url)), ...args],
    { encoding: "utf8" },
  );

test("the offline capability index matches the checker and schema", () => {
  const caps = load("capabilities.json");
  assert.deepEqual(caps.events, Object.fromEntries(inputs));
  assert.deepEqual(caps.effects, Object.fromEntries(effects));
  assert.deepEqual(caps.permissions, permissions);
  const schema = load("manifest.schema.json").properties;
  assert.deepEqual(schema.permissions.items.enum, caps.permissions);
  const program = schema.program.properties;
  assert.deepEqual(
    program.panels.items.properties.blocks.items.properties.kind.enum,
    caps.blocks,
  );
  assert.deepEqual(Object.keys(program.places.properties), caps.places);
  assert.deepEqual(JSON.parse(run("capabilities").stdout), caps);
});
test("the CLI separates invalid host syntax from a real but incompatible release", () => {
  const { accept, reject } = load("host-versions.json");
  for (const text of reject) {
    assert.throws(() => hostRange(text), text);
    assert.throws(() => normalize({ ...manifest("ideas"), requires: text }));
  }
  for (const [spec, v, ok] of accept)
    assert.equal(supportsHost(spec, v), ok, spec + " vs " + v);
  const example = fileURLToPath(new URL("starter/relay.json", import.meta.url));
  assert.equal(run("check", example, "--host", "0.5.3").status, 0);
  assert.match(run("check", example, "--host", "0.5.2").stderr, /不满足/);
});
test("a local host check never implies that a public release can install the package", async () => {
  const p = manifest("ideas");
  const snapshot = { version: "0.4.1", checked: "2026-12-30" };
  const report = await diagnose(p, { host: "0.5.4", publicClient: snapshot });
  assert(report.ok);
  assert.deepEqual(report.publicClient, { ...snapshot, compatible: false });
  const other = await diagnose(p, {
    host: "0.4.1",
    publicClient: { ...snapshot, version: "0.5.4" },
  });
  assert.equal(other.code, "HOST");
  assert.equal(other.publicClient?.compatible, true);
  for (const publicClient of [null, { ...snapshot, version: "bad" }]) {
    const info = await diagnose(p, { host: "0.5.4", publicClient });
    assert(info.ok);
    assert.equal(info.publicClient, undefined);
  }
  const path = fileURLToPath(new URL("starter/ideas.json", import.meta.url));
  const local = load("capabilities.json").publicClient;
  const cli = JSON.parse(run("doctor", path).stdout);
  assert.equal(cli.publicClient.version, local.version);
  assert.equal(cli.publicClient.checked, local.checked);
});
test("a release report checks the exact version, permissions, demos and signatures without executing a guest", async (t) => {
  const path = fileURLToPath(new URL("starter/ideas.json", import.meta.url)),
    p = manifest("ideas");
  const read = (...args: string[]) => JSON.parse(run("doctor", ...args).stdout);
  const report = read(path);
  assert.equal(report.ok, true);
  assert.equal(report.demo.status, "verified");
  assert(!JSON.stringify(report).includes("调音师"));
  const host = read(path, "--host", "0.5.2");
  assert.equal(host.code, "HOST");
  assert(!host.ok);
  assert.equal(read(path, "--previous", path).code, "UPGRADE");
  const next = {
    ...p,
    version: "1.0.1",
    permissions: [...p.permissions, "names"],
  };
  const diff = await diagnose(next, { host: "0.5.3", previous: p });
  assert(diff.ok && diff.upgrade);
  assert.deepEqual(diff.upgrade.added, ["names"]);
  assert.deepEqual(diff.upgrade.retained, ["target"]);
  assert.equal(
    (await diagnose({ ...p, publisher: { key: "bad" } }, { host: "0.5.3" }))
      .code,
    "MANIFEST",
  );
  assert.equal(
    (
      await diagnose(
        { ...normalize(p), publisher: { key: "bad" } },
        { host: "0.5.3" },
      )
    ).code,
    "SIGNATURE",
  );
  const dir = mkdtempSync(join(tmpdir(), "dh-demo-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, "events.json"),
    out = join(dir, "demo.json");
  writeFileSync(input, JSON.stringify(p.program.demo));
  assert.equal(run("attach-demo", path, input, out).status, 0);
  assert.equal(run("replay", out, "--demo").status, 0);
  assert.notEqual(run("attach-demo", path, input, out).status, 0);
  next.program.demo.events[2].expect.metrics.ideas = 500;
  const failure = await diagnose(next, { host: "0.5.3" });
  assert.equal(failure.code, "DEMO");
  assert.equal(failure.demo?.status, "failed");
  assert.equal(failure.demo?.events, 3);
  const broken = join(dir, "broken.json");
  writeFileSync(broken, JSON.stringify(next));
  const checked = run("doctor", broken);
  assert.equal(checked.status, 1);
  assert.equal(JSON.parse(checked.stdout).demo.status, "failed");
  assert(!checked.stdout.includes("调音师"));
  const invalidPrior = join(dir, "invalid-prior.json");
  writeFileSync(invalidPrior, "null");
  assert.equal(read(path, "--previous", invalidPrior).code, "MANIFEST");
});
test("service identifiers in embedded demos follow the desktop character limit", () => {
  const p = manifest("ideas");
  const event = { kind: "service_result", service: "译".repeat(72) };
  p.program.demo = { events: [event] };
  assert.doesNotThrow(() => normalize(p));
  for (const service of ["译".repeat(73), "translate\nroom", "  "]) {
    event.service = service;
    assert.throws(() => normalize(p), /service/);
  }
});
test("each workflow carries a standalone example and only exports public readings", () => {
  const p = manifest("ideas"),
    next = normalize({ ...p, version: "1.0.1" });
  assert(next.program?.demo);
  const result = simulate(next, next.program.demo);
  assert.equal(result.cards[0].value, 1);
  assert.equal(result.cards[1].overlay?.appearance?.anchor, "right");
  assert.ok(!JSON.stringify(result.cards[1].overlay).includes("调音师"));
  const r = manifest("relay"),
    run = simulate(normalize(r), r.program.demo);
  assert.equal(run.effects[0].effect, "handoff");
  for (const change of [
    (c) => {
      c.program.demo.events = [];
    },
    (c) => {
      c.program.demo.token = "unknown";
    },
    (c) => {
      c.program.places.actions = ["accept"];
    },
    (c) => {
      c.program.places.messages = ["accept"];
    },
    (c) => {
      c.program.places.shortcuts = ["capture"];
    },
    (c) => {
      c.program.panels[0].appearance.width = 140;
    },
    (c) => {
      c.program.panels[0].appearance.motion = "random";
    },
    (c) => {
      c.requires = ">=0.5.2";
    },
    (c) => {
      c.permissions = c.permissions.filter((k) => k !== "handoff");
    },
    (c) => {
      c.program.rules[0].effect = "handoff";
      c.program.rules[0].text = "relay again";
    },
  ] satisfies EditFixture[]) {
    const c = structuredClone(p);
    change(c);
    assert.throws(() => normalize(c));
  }
});
