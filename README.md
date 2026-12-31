<p align="center"><img alt="" width="68" height="68" src="web/mark.svg"></p>

<h1 align="center">弹幕姬插件平台 · SDK v1</h1>

<p align="center">主播在浏览器里试用直播工具。作者用 TypeScript 开发、演练、打包和投稿。</p>

<p align="center">
  <a href="https://libra-co.github.io/danmakuhime-plugins/">插件市场</a>　·　
  <a href="https://libra-co.github.io/danmakuhime-plugins/#sdk">运行示例</a>　·　
  <a href="https://libra-co.github.io/danmakuhime-plugins/#guide/typescript">开发文档</a>　·　
  <a href="https://libra-co.github.io/danmakuhime-plugins/authors.html">作者中心</a>
</p>

## 先试用，再安装

在[市场](https://libra-co.github.io/danmakuhime-plugins/#market)输入想做的事，例如“观众排队提问”。点击试用，在模拟直播中查看主播面板和 OBS 公开画面。下载前请填入自己的弹幕姬版本，核对[兼容范围](sdk/COMPATIBILITY.md)与权限。

## 给直播时间线加个按钮

在[开发者页](https://libra-co.github.io/danmakuhime-plugins/#sdk)运行这个例子，模拟一次点击，观察返回的标记请求。真实写入由主播在兼容的桌面端确认。

```ts
import { definePlugin, replayPackage } from "@danmakuhime/sdk";

const plugin = definePlugin({
  sdk: 1,
  id: "dev.example.marker",
  name: "精彩时刻",
  author: "Studio",
  version: "1.0.0",
  description: "点击按钮给直播时间线加上标记。",
  requires: ">=0.5.4, <0.6.0",
  permissions: ["controls", "timeline"],
  program: {
    rules: [
      { id: "mark", on: "button", label: "标记此刻", effect: "marker", text: "精彩时刻" },
    ],
  },
});

const result = await replayPackage(plugin, { events: [{ kind: "button", content: "mark" }] });
console.log(result.effects);
```

| 想做什么 | 从这里开始 |
| --- | --- |
| 新建项目、打包和签名 | [完整工具箱 ZIP](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip) · [第一个插件](sdk/starter/README.md) |
| 在已有 ESM 项目里调用 SDK | [独立 SDK v1](https://libra-co.github.io/danmakuhime-plugins/danmakuhime-sdk-v1.tgz) · [安装与类型检查](sdk/TYPESCRIPT.md) |
| 用网页配置自己的插件 | [在线演练](https://libra-co.github.io/danmakuhime-plugins/#play) → 调整参数 → 导出 TypeScript |
| 调试成品包 | [调试器](https://libra-co.github.io/danmakuhime-plugins/debug.html) · [逐事件检查与模块预算](sdk/DEBUGGING.md) |
| 投稿、修订、查进度 | [作者指南](sdk/PUBLISHING.md) · [审核与撤回](CONTRIBUTING.md) |

下载独立包到项目目录，运行 `npm install --offline --ignore-scripts --save-dev ./danmakuhime-sdk-v1.tgz`。[校验下载摘要](https://libra-co.github.io/danmakuhime-plugins/SHA256SUMS.txt)。工具箱里也附带独立 SDK，无需从 npm 注册表安装同名包。

## 从模板开始

解压工具箱并进入 `DanmakuHime-Plugins` 目录。命令行需要 Node.js 20+。省略 `--ts` 可全程离线编辑 JSON。

```sh
node sdk/pack.mjs init blank dev.example.first Studio first --ts
cd first
npm install --ignore-scripts
npm run check
npm run build
cd ..
node sdk/pack.mjs replay first/manifest.json first/replay.json --trace
node sdk/pack.mjs build first/manifest.json first.dhplugin
node sdk/pack.mjs check first.dhplugin
```

编辑 `first/plugin.ts` 后重新运行项目的构建命令。带模块的插件使用 `pack`，只对自己信任的模块启用执行。投稿密钥始终放在项目目录以外。

## 源码导览

| 目录 | 入口 |
| --- | --- |
| [src/sdk](src/sdk) | [公开入口](src/sdk/index.ts) · [类型契约](src/sdk/types.ts) · [实际示例](src/sdk/examples/marker.ts) · [清单校验](src/sdk/contract.mts) |
| [src/web](src/web) | 市场、演练、文档、作者中心和安装包调试 |
| [sdk](sdk) | [公开能力](sdk/API.md) · [规则与组件](sdk/RULES.md) · [直播工作台](sdk/STUDIO.md) · [JSON Schema](sdk/manifest.schema.json) |
| [market](market) | 签名目录、安装包和演练材料 |
| [src/scripts](src/scripts) | 投稿预检、独立包安装和编译回归测试 |
| [scripts](scripts) | 离线包、独立 SDK 与 Pages 构建 |

维护仓库需要 Node.js 24+ 和 Python 3.9+。运行 `npm ci --ignore-scripts` 和 `npm run verify`，或用 `npm run dev` 本机预览。构建生成 `dist/`，只部署 `dist/pages/`。详见[工程边界](docs/architecture.md)与[贡献指南](CONTRIBUTING.md)。

SDK、工具和文档按 [MIT](LICENSE) 开放。各插件沿用作者声明的许可。弹幕姬桌面应用闭源，开发插件无需取得主程序源码或账号凭据。
