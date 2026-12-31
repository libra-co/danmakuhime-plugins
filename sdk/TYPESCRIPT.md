# 用 TypeScript 开发插件

SDK v1.0.0 提供两种用法。新建项目可以用脚手架，已有的 TypeScript 工程可直接使用独立 ESM 包。两种方式都可以在没有客户端、账号和直播间的机器上完成演练。

## 从模板开始

下载[离线工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)，解压后从根目录执行。下面的示例用剪辑工作台在时间线上标记精彩片段，适配 0.5.4 及以上的兼容客户端。

```sh
node sdk/pack.mjs --version
node sdk/pack.mjs init clipdesk dev.example.clips Studio clips --ts
cd clips
npm install --ignore-scripts
npm run check
npm run build
cd ..
node sdk/pack.mjs watch clips --once
node sdk/pack.mjs build clips/manifest.json clips.dhplugin
node sdk/pack.mjs replay clips.dhplugin clips/replay.json --trace
```

先在 `clips/plugin.ts` 修改展示名。编辑器用 `satisfies Manifest` 检查清单，`sdk-types.d.ts` 随项目生成，无需配置别名。`npm run build` 先编译，再用临时文件替换 `manifest.json`。编译失败时保留上一次生成的清单。不要同时手改这两个文件。

- `plugin.ts` 是编辑入口。`sdk: 1` 选择 SDK v1，`version` 是你的插件版本，`requires` 是主播需要的弹幕姬版本。
- `replay.json` 是独立的合成输入。使用随包演练时也要同步 `program.demo`，用 `watch --once` 检查 `demoChanged` 和未命中的规则。
- `watch` 监听清单和演练材料。每次改完 TypeScript 先在项目目录运行 `npm run build`。监听器不会执行陌生项目里的构建脚本。
- `build` 从清单生成安装包，已有的目标文件会阻止写入。附带可信 `selector.wasm` 的项目要使用 `pack`，详见[调试指南](DEBUGGING.md)。

首次安装编译依赖需要访问 npm 或已有缓存。只想离线编辑 JSON 时省略 `--ts`，直接编辑工具箱生成的清单即可。

## 接入已有项目

将[独立 SDK](https://libra-co.github.io/danmakuhime-plugins/danmakuhime-sdk-v1.tgz)下载至项目根目录，按需核对[下载摘要](https://libra-co.github.io/danmakuhime-plugins/SHA256SUMS.txt)。该包无运行时依赖，从文件安装即可。建议用 Node.js 20+、TypeScript 5.7+ 和 ESM。

```sh
npm install --offline --ignore-scripts --save-dev ./danmakuhime-sdk-v1.tgz
```

在已安装 TypeScript 的项目中把以下内容保存为 `trial.mts`。按钮和时间线标记各有一项权限。演练对收到的规则编号做断言，权限或条件不匹配时会直接报出出错步骤。

```ts
import {
  compilePlugin, definePlugin, defineScenario, diagnose, replayPackage,
} from "@danmakuhime/sdk";

const plugin = definePlugin({
  sdk: 1,
  id: "dev.example.marker",
  name: "精彩时刻",
  author: "Studio",
  version: "1.0.0",
  description: "点击按钮标记精彩时刻。",
  requires: ">=0.5.4, <0.6.0",
  permissions: ["controls", "timeline"],
  program: {
    rules: [
      { id: "mark", on: "button", label: "标记此刻", effect: "marker", text: "精彩时刻" },
    ],
  },
});
const scenario = defineScenario({
  events: [{ kind: "button", content: "mark", expect: { applied: ["mark"] } }],
});
const artifact = compilePlugin(plugin);
const report = await diagnose(artifact, { host: "0.5.4" });
if (!report.ok) throw new Error(report.message);
const result = await replayPackage(artifact, scenario, { trace: true });
console.log(result.trace[0].applied, result.effects);
```

```sh
npx --no-install tsc trial.mts --target es2022 --module nodenext --strict
node trial.mjs
```

结果应有规则 `mark` 和动作 `marker`。演练不会写入主播的直播时间线。在 TypeScript 6 下，如果当前目录已有 `tsconfig.json`，单独编译示例时请给 `tsc` 加 `--ignoreConfig`，也可以沿用项目配置直接编译整个项目。

## 从网页带走可运行的例子

在[在线演练](https://libra-co.github.io/danmakuhime-plugins/#play)调整设置和模拟事件。点击「导出 TypeScript」，即可得到同时包含清单、演练项目和 `rehearse()` 函数的 `plugin.ts`。把它放在装有独立 SDK 的 ESM 项目中，导入并调用 `rehearse()` 即可检查结果。只想保存单份 JSON 时，在设置或清单页保存清单，切换至模拟事件页保存演练。

## 公开接口

| 接口 | 用途 |
| --- | --- |
| `SDK_VERSION` 与 `SDK_MAJOR` | 精确工具版本与清单使用的主版本 |
| `definePlugin` | 检查权限和规则关联，保留字段与规则编号的字面量类型 |
| `defineScenario` | 验证模拟项目、事件、作用域和检查项的结构 |
| `compilePlugin` | 将源清单编译成未签名的桌面包对象。可同时绑定已编译的选择器字节 |
| `diagnose` | 核验结构、签名、兼容性、升级风险与内嵌演练，返回可区分成功和失败的报告 |
| `replayPackage` | 按顺序模拟事件。传入 `trace: true` 后返回逐条跟踪。默认拒绝执行模块 |

SDK 还提供清单类型、事件联合类型、选择器输入输出、面板与演练结果。可以直接导入 `@danmakuhime/sdk/manifest.schema.json` 和 `@danmakuhime/sdk/capabilities.json`。安装包只包含规则、资源声明和可选的受限模块，弹幕姬不会运行 TypeScript 或 Node.js 脚本。

## 使用 WebAssembly 选择器

在 Node.js 中可把 `readFileSync("selector.wasm")` 返回的字节直接传给 `compilePlugin(plugin, { selector })`。浏览器使用 `Uint8Array`。空模块、超过 512 KiB 的文件和不符合接口的模块会被拒绝。不要在源清单里手填 Base64、包格式或签名。

编译只做静态检查。核实作者和代码后，才能用 `replayPackage(artifact, scenario, { allowWasm: true, trace: true })` 运行模块。生成可分发的签名包时仍按[调试指南](DEBUGGING.md)使用 `pack`，比对最终文件的演练结果。

## 交付给主播

先检查[版本与迁移](COMPATIBILITY.md)，再到[调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html)打开最终安装包。需要公开分发时按[签名与投稿](PUBLISHING.md)准备作者证明、许可、源清单和模拟事件。在公开目录收录之前，不要把本地验签当作市场审核。
