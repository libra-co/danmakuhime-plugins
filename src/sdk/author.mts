#!/usr/bin/env node
import { SDK_VERSION } from "./version.mjs";
import { isRecord, messageOf } from "./values.mjs";
import { prepare, plan, fresh } from "./submission.mjs";
import { github, currentCatalog, submit, field } from "./author-github.mjs";
import {
  base,
  githubName,
  submissionStatus,
  stages,
  withdrawalLink,
} from "./publication.mjs";

const help = `插件作者工具 · 在 SDK 所在目录运行
  node sdk/author.mjs prepare <GitHub账号> <项目目录> <私钥路径> <投稿根目录> [--with-source]
  node sdk/author.mjs plan <GitHub账号> <版本目录>
  node sdk/author.mjs submit <GitHub账号> <版本目录> [--confirm 确认摘要] [--fork] [--revise PR编号]
  node sdk/author.mjs status <投稿PR编号或链接>
  node sdk/author.mjs mine
  node sdk/author.mjs withdraw <插件编号>

prepare 和 plan 完全本地运行。submit 未给确认摘要时仅预览。
联网命令使用 GitHub CLI 已登录的 github.com 账号。私钥永远留在本机。
--fork 允许首次建立平台的公开个人副本。--revise 只修改本账号对应的待审稿。
withdraw 只生成 GitHub 撤回申请链接，提交前请检查范围并补全原因。`;

function print(p: import("./submission.mjs").SubmissionPlan) {
  if (p.target) console.log("已准备版本目录", p.target);
  console.log("投稿账号", p.account, "·", p.id, p.version);
  console.log("签名内容摘要", p.digest);
  console.log(
    "材料通过 ·",
    p.behavior === "verified"
      ? "声明式行为通过"
      : p.behavior === "manual"
        ? "模块行为待验，请用 audit --allow-wasm 复核"
        : "演练无业务断言，请补充 expect",
    "·",
    p.checks,
    "条含断言",
  );
  console.log("将公开以下文件，请逐项核对内容与许可");
  for (const f of p.files) console.log(f.name, f.bytes.length + " B", f.sha256);
  console.log("确认摘要", p.fingerprint);
  console.log(
    "请使用 submit 命令，并在确认以上文件可公开后附加 --confirm 和完整确认摘要。",
  );
}

async function main([op, ...args]: string[]) {
  if ((op === "--version" || op === "-v") && !args.length) {
    console.log("DanmakuHime SDK " + SDK_VERSION);
    return;
  }
  if (!op || op === "--help" || op === "help") {
    console.log(help);
    return;
  }
  if (
    op === "prepare" &&
    (args.length === 4 || (args.length === 5 && args[4] === "--with-source"))
  ) {
    print(prepare(args[0], args[1], args[2], args[3], args.length === 5));
    return;
  }
  if (op === "plan" && args.length === 2) {
    print(plan(args[0], args[1]));
    return;
  }
  if (op === "submit" && args.length >= 2) {
    const [user, dir, ...flags] = args,
      options: import("./author-github.mjs").SubmitOptions = {};
    for (let i = 0; i < flags.length; i++) {
      const flag = flags[i];
      if (flag === "--fork") options.fork = true;
      else if (flag === "--confirm" && flags[i + 1])
        options.confirm = flags[++i];
      else if (flag === "--revise" && flags[i + 1]) options.revise = flags[++i];
      else throw Error(help);
    }
    const p = plan(user, dir);
    if (!options.confirm) {
      print(p);
      return;
    }
    const info = await submit(p, options);
    console.log("投稿已登记", info.url);
    console.log("检查进度 · node sdk/author.mjs status", info.number);
    return;
  }
  if (op === "status" && args.length === 1) {
    const data = await submissionStatus(
      github,
      await fresh(await currentCatalog(github)),
      args[0],
    );
    console.log(
      data.name,
      data.version,
      "·",
      stages[data.stage],
      "· 目录 #" + data.revision,
    );
    console.log(data.url);
    if (data.reason || data.latest || data.feedback)
      console.log(
        (data.reason || data.latest || data.feedback).replace(/\p{Cc}/gu, " "),
      );
    return;
  }
  if (
    (op === "mine" && args.length === 0) ||
    (op === "withdraw" && args.length === 1)
  ) {
    const account = githubName(field(github("user"), "login"));
    const catalog = await fresh(await currentCatalog(github));
    const keys = catalog.publishers
      .filter((p) => p.github === account)
      .map((p) => p.key);
    const mine = catalog.items.filter((r) =>
      keys.includes(r.package.publisher.key),
    );
    if (op === "withdraw") {
      const item = mine.find((r) => r.package.id === args[0]);
      if (!item) throw Error("请核对账号和当前上架的插件编号");
      console.log("请在 GitHub 补充原因并确认提交。此命令没有发出撤回申请。");
      console.log(
        withdrawalLink(item.package.id, item.package.version, item.digest),
      );
      return;
    }
    console.log(
      account,
      "· 已上架",
      mine.length,
      "个插件 · 目录 #" + catalog.revision,
    );
    for (const item of mine)
      console.log(item.package.id, item.package.version, item.package.requires);
    const list = github(
      "search/issues?q=" +
        encodeURIComponent(
          "repo:" + base.slice(6) + " is:pr author:" + account,
        ) +
        "&sort=updated&per_page=30",
    );
    console.log("最近的公开 PR，包括工具和文档贡献");
    if (!isRecord(list) || !Array.isArray(list.items))
      throw Error("无法读取投稿列表");
    for (const pr of list.items)
      console.log(
        "#" + pr.number,
        pr.state,
        String(pr.title).replace(/\p{Cc}/gu, " "),
      );
    return;
  }
  throw Error(help);
}

try {
  await main(process.argv.slice(2));
} catch (e) {
  console.error(messageOf(e));
  process.exitCode = 1;
}
