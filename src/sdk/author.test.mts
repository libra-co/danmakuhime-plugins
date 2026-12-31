import test from "node:test";
import { isRecord } from "./values.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  base,
  project,
  web,
  githubName,
  prNumber,
  stageOf,
  submissionStatus,
  compareRelease,
  withdrawalLink,
  versionPath,
} from "./publication.mjs";
import { bundled, prepare, plan, fresh } from "./submission.mjs";
import { branchName, submit } from "./author-github.mjs";

const account = "example-author";
const repo = "repos/" + account + "/danmakuhime-plugins";
const sha = (n: number) => n.toString(16).padStart(40, "0");
const raw = (b: Buffer) => ({
  encoding: "base64",
  content: b.toString("base64"),
  size: b.length,
});
const cli = (file: string, ...args: string[]) => {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./" + file + ".mjs", import.meta.url)), ...args],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
function example(t: import("node:test").TestContext) {
  const tmp = mkdtempSync(join(tmpdir(), "author-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const project = join(tmp, "sample"),
    key = join(tmp, "secret.pem");
  cli("pack", "init", "rundown", "org.example.rundown", "Studio", project);
  cli("pack", "keygen", key);
  writeFileSync(join(project, "README.md"), "演练后有三条安排。");
  writeFileSync(join(project, "LICENSE"), "用于离线测试");
  writeFileSync(join(project, ".env"), "excluded");
  writeFileSync(join(project, "selector.c"), "// optional");
  const p = prepare(account, project, key, join(tmp, "submissions"));
  return { tmp, project, key, p };
}

test("a broken selector link cannot turn a source project into a declarative submission", (t) => {
  const { project, key, tmp } = example(t);
  symlinkSync(join(tmp, "missing.wasm"), join(project, "selector.wasm"));
  assert.throws(
    () => prepare(account, project, key, join(tmp, "second")),
    /模块|普通文件/,
  );
});
test("only explicitly named files are prepared and submit without confirmation stays offline", async (t) => {
  const { p, project, key, tmp } = example(t);
  assert.deepEqual(
    p.files.map((f) => f.name),
    [
      "LICENSE",
      "README.md",
      "author.json",
      "manifest.json",
      "plugin.dhplugin",
      "replay.json",
    ],
  );
  assert(!p.files.some((f) => f.bytes.includes(readFileSync(key))));
  assert.throws(
    () => prepare(account, project, key, join(tmp, "submissions")),
    /已存在/,
  );
  assert.equal(plan(account, p.target).fingerprint, p.fingerprint);
  assert.match(
    cli("author", "submit", account, p.target),
    new RegExp(p.fingerprint),
  );
  assert.throws(() => plan("other", p.target), /账号/);
  const source = prepare(account, project, key, join(tmp, "published"), true);
  assert.equal(
    source.files.find((f) => f.name === "selector.c")?.bytes.toString(),
    "// optional",
  );
  symlinkSync(key, join(p.target, "selector.rs"));
  assert.throws(() => plan(account, p.target), /普通文件/);
  writeFileSync(join(source.target, "README.md"), readFileSync(key));
  assert.throws(() => plan(account, source.target), /凭据|密钥/);
  const pkg = JSON.parse(
    p.files.find((f) => f.name === "plugin.dhplugin")?.bytes.toString("utf8") ??
      "",
  );
  const c = await fresh(bundled());
  const check = await compareRelease(pkg, c);
  assert.equal(check.account, undefined);
  assert.equal(check.digest, p.digest);
  assert.deepEqual(check.added, pkg.permissions);
  await assert.rejects(
    () => compareRelease({ ...pkg, name: "unsigned edit" }, c),
    /签名/,
  );
  await assert.rejects(
    () =>
      compareRelease(pkg, {
        ...c,
        revocations: [{ kind: "digest", value: p.digest, reason: "stop" }],
      }),
    /撤回/,
  );
});

type Fork = {
  owner: { login: string };
  parent: { full_name: string };
  fork: boolean;
  private: boolean;
};
type TestPR = {
  number: number;
  state: string;
  user: { login: string };
  base: { ref: string; repo: { full_name: string } };
  head: { ref: string; repo: { full_name: string }; sha: string };
};
function fakeGitHub(p: import("./submission.mjs").SubmissionPlan) {
  const writes: { path: string; method: string; payload: unknown }[] = [],
    blobs = new Map<string, unknown>(),
    branch = branchName(p);
  const state: { login: string; exists?: boolean; repo?: Fork } = {
    login: account,
    repo: {
      owner: { login: account },
      parent: { full_name: project },
      fork: true,
      private: false,
    },
  };
  let files: { filename: string; status: string; sha?: string }[] = [],
    head: string | undefined,
    pr: TestPR | undefined,
    n = 1000;
  const request = async (path: string, method = "GET", payload?: unknown) => {
    if (method === "GET") {
      if (path === "user") return { login: state.login };
      if (path === base + "/branches/main")
        return { commit: { sha: sha(1), commit: { tree: { sha: sha(2) } } } };
      if (path === base + "/contents/market/catalog.json?ref=" + sha(1))
        return bundled();
      if (
        path ===
        base + "/contents/" + p.path.slice(0, -1) + "?ref=" + sha(1)
      ) {
        if (state.exists) return [{ type: "file", name: "README.md" }];
        throw Object.assign(Error("Missing"), { status: 404 });
      }
      if (path === repo && state.repo) return state.repo;
      if (path.startsWith(base + "/pulls?state=all&base=main&head="))
        return pr ? [pr] : [];
      if (path === repo + "/git/ref/heads/" + branch && head)
        return { object: { sha: head } };
      if (path === repo + "/compare/libra-co:main..." + head) return { files };
      if (path === repo + "/git/commits/" + head)
        return { tree: { sha: sha(10) } };
      if (path.startsWith(repo + "/git/blobs/"))
        return blobs.get(path.split("/").at(-1) ?? "");
      if (path === repo || path === repo + "/git/ref/heads/" + branch)
        throw Object.assign(Error("Missing"), { status: 404 });
      assert.fail("unexpected read " + path);
    }
    assert(isRecord(payload));
    writes.push({ path, method, payload });
    const next = sha(n++);
    if (path === base + "/forks") {
      state.repo = {
        owner: { login: account },
        parent: { full_name: project },
        fork: true,
        private: false,
      };
      return {};
    }
    if (path === repo + "/git/blobs") {
      blobs.set(next, payload);
      return { sha: next };
    }
    if (path === repo + "/git/trees") {
      assert(
        typeof payload.base_tree === "string" && Array.isArray(payload.tree),
      );
      assert.ok([sha(2), sha(10)].includes(payload.base_tree));
      files = payload.tree.map((f: unknown) => {
        assert(
          isRecord(f) &&
            typeof f.path === "string" &&
            typeof f.sha === "string",
        );
        assert(f.path.startsWith(p.path));
        return { filename: f.path, sha: f.sha, status: "added" };
      });
      return { sha: next };
    }
    if (path === repo + "/git/commits") {
      assert.deepEqual(payload.parents, [head || sha(1)]);
      return { sha: next };
    }
    if (path === repo + "/git/refs") {
      assert.equal(payload.ref, "refs/heads/" + branch);
      assert(!head);
      assert(typeof payload.sha === "string");
      head = payload.sha;
      return {};
    }
    if (path === repo + "/git/refs/heads/" + branch) {
      assert.equal(method, "PATCH");
      assert.equal(payload.force, false);
      assert(typeof payload.sha === "string");
      head = payload.sha;
      assert(pr);
      pr.head.sha = head;
      return {};
    }
    if (path === base + "/pulls") {
      assert.equal(payload.draft, false);
      assert.equal(payload.base, "main");
      assert.equal(payload.head, account + ":" + branch);
      assert(head);
      pr = {
        number: 17,
        state: "open",
        user: { login: account },
        base: { ref: "main", repo: { full_name: project } },
        head: { ref: branch, repo: { full_name: repo.slice(6) }, sha: head },
      };
      return pr;
    }
    assert.fail("unexpected write " + path);
  };
  return {
    writes,
    request,
    state,
    get pr() {
      assert(pr);
      return pr;
    },
    get files() {
      return files;
    },
  };
}

test("author submission enforces the actor, fork, exact confirmation, idempotent retry and explicit revisions", async (t) => {
  const { p } = example(t),
    api = fakeGitHub(p);
  const opts = { confirm: p.fingerprint };
  await assert.rejects(
    () => submit(p, { confirm: "old" }, api.request),
    /确认摘要/,
  );
  api.state.login = "intruder";
  await assert.rejects(() => submit(p, opts, api.request), /账号/);
  api.state.login = account;
  api.state.exists = true;
  await assert.rejects(
    () => submit(p, { ...opts, fork: true }, api.request),
    /已合并/,
  );
  api.state.exists = false;
  assert(api.state.repo);
  api.state.repo.fork = false;
  await assert.rejects(() => submit(p, opts, api.request), /同名仓库/);
  api.state.repo = undefined;
  await assert.rejects(() => submit(p, opts, api.request), /fork/);
  assert.equal(api.writes.length, 0);
  const result = await submit(p, { ...opts, fork: true }, api.request);
  assert.equal(result.number, 17);
  assert.equal(result.url, web + "/pull/17");
  assert.equal(
    api.writes.filter((w) => w.path === repo + "/git/blobs").length,
    p.files.length,
  );
  const n = api.writes.length;
  assert.equal((await submit(p, opts, api.request)).reused, true);
  assert.equal(api.writes.length, n);
  writeFileSync(join(p.target, "README.md"), "修订说明");
  const next = plan(account, p.target);
  await assert.rejects(() => submit(next, opts, api.request), /确认摘要/);
  const confirm = next.fingerprint;
  await assert.rejects(() => submit(next, { confirm }, api.request), /revise/);
  await assert.rejects(
    () => submit(next, { confirm, revise: "18" }, api.request),
    /待审核/,
  );
  assert.equal(api.writes.length, n);
  assert.equal(
    (await submit(next, { confirm, revise: 17 }, api.request)).number,
    17,
  );
  assert.equal(api.writes.filter((w) => w.path === base + "/pulls").length, 1);
  assert.equal(api.writes.at(-1)?.method, "PATCH");
  api.files.push({ filename: "README.md", status: "added" });
  await assert.rejects(
    () => submit(next, { confirm, revise: 17 }, api.request),
    /无关改动/,
  );
  api.pr.user.login = "other";
  await assert.rejects(() => submit(next, { confirm }, api.request), /不符/);
  api.pr.state = "closed";
  await assert.rejects(() => submit(next, { confirm }, api.request), /已关闭/);
});

test("status checks exact signed bytes and separates review, merge, update and withdrawal", async () => {
  const catalog = await fresh(bundled());
  const item = catalog.items.find(
    (i) => i.package.id === "io.github.libra-co.qboard",
  );
  assert(item);
  const { package: pkg, digest } = item;
  const author = catalog.publishers.find(
    (p) => p.key === pkg.publisher.key,
  )?.github;
  assert(author);
  const pull: import("./publication.mjs").PullSummary & { number: number } = {
    number: 2,
    user: { login: author },
    state: "open",
    head: { sha: sha(3) },
    base: { ref: "main", repo: { full_name: project } },
    changed_files: 2,
  };
  const path = "submissions/" + pkg.id + "/" + pkg.version + "/plugin.dhplugin";
  const api = async (pathName: string) => {
    if (pathName === base + "/pulls/2") return pull;
    if (pathName === base + "/pulls/2/files?per_page=100")
      return [
        { filename: path, status: "added", sha: sha(4) },
        {
          filename: path.replace("plugin.dhplugin", "author.json"),
          status: "added",
          sha: sha(5),
        },
      ];
    if (pathName === base + "/pulls/2/reviews?per_page=100") return [];
    if (pathName === base + "/git/blobs/" + sha(5))
      return raw(
        Buffer.from(
          JSON.stringify(catalog.publishers.find((p) => p.github === author)),
        ),
      );
    if (pathName === base + "/git/blobs/" + sha(4))
      return raw(Buffer.from(JSON.stringify(pkg)));
    assert.fail(pathName);
  };
  const verify = await submissionStatus(api, catalog, web + "/pull/2");
  assert.equal(verify.stage, "published");
  assert.equal(verify.digest, digest);
  pull.user.login = "another-user";
  await assert.rejects(() => submissionStatus(api, catalog, 2), /投稿账号/);
  pull.user.login = author;
  await assert.rejects(
    () =>
      submissionStatus(
        async (path) =>
          path.endsWith(sha(5))
            ? raw(
                Buffer.from(
                  JSON.stringify({
                    ...catalog.publishers[0],
                    proof: "invalid",
                  }),
                ),
              )
            : api(path),
        catalog,
        2,
      ),
    /证明验签/,
  );
  assert((await compareRelease(pkg, catalog)).published);
  const review = {
    state: "APPROVED",
    commit_id: sha(3),
    user: { login: "reviewer" },
    author_association: "COLLABORATOR",
  };
  const decide = (
    reviews: import("./publication.mjs").Review[] = [],
    doc: import("./catalog.mjs").Catalog = { ...catalog, items: [] },
  ) => stageOf({ pull, reviews, pkg, digest, catalog: doc, author }).stage;
  assert.equal(decide(), "review");
  assert.equal(decide([{ ...review, author_association: "NONE" }]), "review");
  assert.equal(decide([{ ...review, user: { login: author } }]), "review");
  assert.equal(decide([{ ...review, commit_id: sha(8) }]), "review");
  assert.equal(decide([review]), "approved");
  assert.equal(decide([{ ...review, state: "CHANGES_REQUESTED" }]), "changes");
  assert.equal(decide([review, { ...review, state: "DISMISSED" }]), "review");
  pull.state = "closed";
  assert.equal(decide(), "closed");
  pull.merged = true;
  assert.equal(decide(), "pending");
  assert.equal(
    decide([], {
      ...catalog,
      items: [
        { ...item, package: { ...pkg, version: "99.0.0" }, digest: "new" },
      ],
    }),
    "superseded",
  );
  assert.equal(
    decide([], {
      ...catalog,
      revocations: [{ kind: "id", value: pkg.id, reason: "removed" }],
    }),
    "withdrawn",
  );
  assert.equal(
    decide([], {
      ...catalog,
      items: [{ ...item, package: pkg, digest: "other" }],
    }),
    "different",
  );
  assert.equal(decide([], catalog), "published");
  assert.throws(() => versionPath([path, "other/file"]));
  assert.throws(() => prNumber("https://example.org/pull/2"));
  assert.throws(() => githubName("a/../../"));
  assert.throws(() => githubName(undefined));
  assert.equal(
    new URL(withdrawalLink(pkg.id, pkg.version, digest)).pathname,
    "/" + project + "/issues/new",
  );
});
