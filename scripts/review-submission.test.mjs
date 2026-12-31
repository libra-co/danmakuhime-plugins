import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepare } from "../sdk/submission.mjs";

test("check the exact PR objects against trusted tooling without executing contributed code", (t) => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const tmp = mkdtempSync(join(tmpdir(), "dh-review-test-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const incoming = join(tmp, "incoming"),
    project = join(tmp, "demo"),
    key = join(tmp, "private.pem"),
    actor = "studio-test";
  const pack = (...args) =>
    execFileSync(process.execPath, [join(root, "sdk/pack.mjs"), ...args]);
  pack("init", "ideas", "io.example.demo", "Studio Test", project);
  pack("keygen", key);
  writeFileSync(join(project, "LICENSE"), "MIT");
  writeFileSync(join(project, "README.md"), "Studio Test");
  execFileSync("git", ["init", "-q", incoming]);
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-C",
        incoming,
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { encoding: "utf8" },
    ).trim();
  const commit = () => {
    git("add", "--all");
    git("commit", "-qm", "test", "--allow-empty");
    return git("rev-parse", "HEAD");
  };
  const base = commit();
  const { target } = prepare(
    actor,
    project,
    key,
    join(incoming, "submissions"),
  );
  const check = (head, name = actor, from = base) =>
    spawnSync(
      process.execPath,
      [join(root, "scripts/review-submission.mjs"), incoming, from, head, name],
      { encoding: "utf8" },
    );
  const good = commit();
  const verify = check(good);
  assert.equal(verify.status, 0, verify.stderr);
  assert.notEqual(check(good, "someone-else").status, 0);
  writeFileSync(join(target, "untrusted.js"), "throw Error('never run me')");
  const more = commit();
  assert.equal(check(more).status, 0);
  assert.notEqual(check(more, actor, good).status, 0);
  writeFileSync(
    join(target, "replay.json"),
    JSON.stringify({ events: [{ kind: "like" }] }),
  );
  assert.match(check(commit()).stderr, /演练/);
  symlinkSync("manifest.json", join(target, "alias"));
  assert.match(check(commit()).stderr, /普通文件/);
  writeFileSync(join(incoming, "outside.txt"), "unapproved");
  assert.match(check(commit()).stderr, /submissions/);
});
