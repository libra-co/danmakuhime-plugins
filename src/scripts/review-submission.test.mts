import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepare } from "../sdk/submission.mjs";

function fixture(t: import("node:test").TestContext, demo?: unknown) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const tmp = mkdtempSync(join(tmpdir(), "dh-review-test-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const incoming = join(tmp, "incoming"),
    project = join(tmp, "demo"),
    key = join(tmp, "private.pem"),
    actor = "studio-test";
  const pack = (...args: string[]) =>
    execFileSync(process.execPath, [join(root, "sdk/pack.mjs"), ...args]);
  pack("init", "ideas", "io.example.demo", "Studio Test", project);
  if (demo) {
    const manifest = join(project, "manifest.json");
    const pkg = JSON.parse(readFileSync(manifest, "utf8"));
    pkg.program.demo = demo;
    writeFileSync(manifest, JSON.stringify(pkg));
    writeFileSync(join(project, "replay.json"), JSON.stringify(demo));
  }
  pack("keygen", key);
  writeFileSync(join(project, "LICENSE"), "MIT");
  writeFileSync(join(project, "README.md"), "Studio Test");
  execFileSync("git", ["init", "-q", incoming]);
  const git = (...args: string[]) =>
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
  const prepared = prepare(actor, project, key, join(incoming, "submissions"));
  const check = (head: string, name = actor, from = base) =>
    spawnSync(
      process.execPath,
      [join(root, "scripts/review-submission.mjs"), incoming, from, head, name],
      { encoding: "utf8" },
    );
  return {
    commit,
    check,
    incoming,
    actor,
    prepared,
    target: prepared.target,
    base,
    git,
    tmp,
  };
}

test("a submission opened before main advances uses the exact GitHub merge parents", (t) => {
  const { commit, check, incoming, actor, base, git, tmp } = fixture(t);
  const head = commit();
  git("checkout", "--detach", "-q", base);
  writeFileSync(join(incoming, "platform.txt"), "new toolkit");
  const current = commit();
  git("merge", "-q", "--no-ff", "-m", "merge", head);
  const merge = git("rev-parse", "HEAD");
  assert.notEqual(current, base);
  assert.notEqual(check(merge, actor, base).status, 0);
  const workflow = readFileSync(
    new URL("../../.github/workflows/review.yml", import.meta.url),
    "utf8",
  );
  // Exercise the actual gate. The checkout is untrusted, so the gate must
  // remain inline until the trusted first parent has been identified.
  const step = workflow.split("id: scope")[1].split("\n      - ")[0];
  const body = step.split("run: |\n")[1];
  assert(body && !body.includes("${{"));
  assert(workflow.includes("BASE: ${{ steps.scope.outputs.base }}"));
  const output = join(tmp, "output");
  function classify(
    overrides: Partial<
      Record<
        "PR_HEAD" | "GITHUB_SHA" | "GITHUB_REF" | "GITHUB_EVENT_NAME",
        string
      >
    > = {},
  ) {
    writeFileSync(output, "");
    const result = spawnSync("bash", ["-c", body], {
      cwd: tmp,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        HOME: tmp,
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_REF: "refs/pull/42/merge",
        GITHUB_SHA: merge,
        PR_NUMBER: "42",
        PR_HEAD: head,
        BASE: base,
        GITHUB_OUTPUT: output,
        ...overrides,
      },
    });
    return {
      status: result.status,
      output: readFileSync(output, "utf8").trim(),
    };
  }
  assert.deepEqual(classify(), {
    status: 0,
    output: "base=" + current + "\nplatform=false",
  });
  assert.equal(check(merge, actor, current).status, 0);
  for (const invalid of [
    { PR_HEAD: current },
    { GITHUB_SHA: head },
    { GITHUB_REF: "refs/pull/42/head" },
  ]) {
    assert.notEqual(classify(invalid).status, 0);
  }
  git("checkout", "--detach", "-q", head);
  assert.notEqual(classify({ GITHUB_SHA: head, PR_HEAD: base }).status, 0);
  assert.deepEqual(classify({ GITHUB_EVENT_NAME: "push" }), {
    status: 0,
    output: "platform=true",
  });
});

test("local and trusted submission checks flag empty selectors without rejecting the materials", (t) => {
  const { commit, check, prepared } = fixture(t, {
    events: [
      {
        kind: "chat",
        content: "sample",
        expect: { data: {}, metrics: {}, absent: [] },
      },
    ],
  });
  assert.equal(prepared.behavior, "no_assertions");
  assert.equal(prepared.checks, 0);
  const verify = check(commit());
  assert.equal(verify.status, 0, verify.stderr);
  assert.match(verify.stdout, /无业务断言.*0 条含断言/);
});

test("check the exact PR objects against trusted tooling without executing contributed code", (t) => {
  const { commit, check, incoming, actor, target, prepared } = fixture(t);
  const good = commit();
  const verify = check(good);
  assert.equal(verify.status, 0, verify.stderr);
  assert.equal(prepared.behavior, "verified");
  assert.match(
    verify.stdout,
    new RegExp("声明式行为通过.*" + prepared.checks + " 条含断言"),
  );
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
