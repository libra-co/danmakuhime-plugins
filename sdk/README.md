# 弹幕姬 SDK v1 与命令行工具

[在线试用](https://libra-co.github.io/danmakuhime-plugins/) · [SDK v1](API.md) · [兼容与迁移](COMPATIBILITY.md) · [署名和上架](PUBLISHING.md) · [MIT 许可](LICENSE)

[用两个插件跑通剪辑交接](STUDIO.md) · 0.5.4 本机验收，含 6 个可独立修改的新模板和双插件联动演练。

请下载[离线工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)，在解压后的根目录运行以下命令。若从仓库构建，请先按[贡献指南](https://github.com/libra-co/danmakuhime-plugins/blob/main/CONTRIBUTING.md)生成 `dist/`，进入该目录后再操作。只需要 Node.js 20 或更高版本。声明式插件的创建、演练、打包和签名不依赖桌面源码或原生工具。

```sh
node sdk/pack.mjs init signals dev.example.feedback "作者" feedback
node sdk/pack.mjs replay feedback/manifest.json feedback/replay.json
node sdk/pack.mjs build feedback/manifest.json feedback/local.dhplugin
node sdk/pack.mjs check feedback/local.dhplugin
node --test sdk/test.mjs
```

可直接打开[动态清单](starter/rundown.json)和[换场、断线与迁移样本](starter/rundown-state.json)。在弹幕姬 0.5.2 的插件实验室无需登录即可重放。用[作者中心](https://libra-co.github.io/danmakuhime-plugins/authors.html)核验签名包和查看审核进度。`node sdk/author.mjs --help` 提供离线准备和自助投稿命令。

请优先[调试最终安装包](DEBUGGING.md)。Node 可以验签并回放签名包。执行可信的 WebAssembly 包需要显式添加 `--allow-wasm`，可加 `--trace` 检查每条事件。需要评估执行预算时，使用[可选的 wasmi 检查](DEBUGGING.md#可选的-webassembly-预算检查)。下文的 `./dhplugin` 仅随 Mac 工具箱提供，公开仓库不含主程序与该二进制工具。

**先用[第三方插件入门](starter/README.md)完成一次从制作到安装的演练**。详见[规则与组件](RULES.md)。支持声明式规则、匿名身份、持久累计、待办、动作、界面与 OBS 组件，以及可选 WebAssembly 选择器。新项目从[SDK v1 模板](TYPESCRIPT.md)开始。[每日签到](examples/checkin.json)、[目标条](examples/goal.json)和[房管口令](examples/director.json)保留原有桌面格式，改写前请看[迁移指南](COMPATIBILITY.md)。

Mac 工具箱内置 `dhplugin`，打包、校验和演练不需要应用源码。以下命令以解压得到的 `DanmakuHime-SDK` 目录为工作目录。

## 消息操作与插件联动

在 0.5.3 兼容客户端上，主播可把一条弹幕交给指定插件、主动绑定前台快捷键，并逐次确认插件间的文字转交。作者可以提供进度环、布局和动效，订阅点赞、分享与 PK 状态。见[直播联动与随包演练](WORKFLOWS.md)。

```sh
node sdk/pack.mjs capabilities
node sdk/pack.mjs doctor sdk/starter/ideas.json --host 0.5.3
node sdk/pack.mjs replay sdk/starter/ideas.json --demo
```

## TypeScript 项目

[TypeScript 开发指南](TYPESCRIPT.md)介绍如何使用独立的 `@danmakuhime/sdk`。完整工具箱的 `sdk/index.js` 是 ESM 入口，`sdk/index.d.ts` 提供类型。只需要编辑器提示时可单独使用 `sdk/types.d.ts`。若直接在工具箱里工作，可在根目录新建 `trial.mts`，相对路径引用以下模块。

```ts
import type { ReplayEvent, Scenario } from "./sdk/index.js";
import { asScenario, desktopProject } from "./sdk/scenario.mjs";

const events: ReplayEvent[] = [
  {kind:"button", content:"add", input:"介绍主题"},
  {kind:"list", panel:"desk", block:0, op:"remove", row:0},
  {kind:"list", panel:"desk", block:0, op:"undo",
   expect:{data:{items:["介绍主题"]}}}
];
const trial: Scenario = desktopProject(asScenario(events));
```

`row` 和 `block` 从 0 开始。除撤销外的行操作需要行号，`access` 至少提供 `grants` 或 `sources`。用 `tsc --strict --noEmit --target es2022 --module nodenext trial.mts` 检查类型，再通过演练验证实际权限与数据。

## 演练示例

以下是 Mac 工具箱的命令。0.5.4 的 `--simulate` 会直接运行插件模块，请仅用于确认来源的代码。只想查看包时请用 `--check`。使用 Node 开发含 `selector.wasm` 的项目时，参见[源码检查和打包](DEBUGGING.md#清单旁边有-selectorwasm-时)。

```sh
./dhplugin --check sdk/examples/questions.dhplugin
./dhplugin --simulate sdk/examples/questions.dhplugin sdk/examples/replay.json
```

同一个 [模拟事件文件](examples/replay.json) 可用于旧包格式 1 和 2。格式 1 读取可选的单数 `setting` 短文本和声明过的实时弹幕、醒目留言、付费礼物或上舰事件，跳过补回和重复编号，输出 `note` 与 `highlight` 建议。格式 2 使用复数 `settings` 对象，还能核对组件数值和时间间隔。演练不会向外发送任何动作。

## 桌面包格式 1 兼容指南

主播从「偏好设置 → 扩展与诊断」安装单个 `.dhplugin` 文件。开发者可以单独分发插件，无需修改弹幕姬、注册 Rust 服务或注入网页。旧格式 1 适合私有提醒、弹幕整理和需要主播点头才能上屏的文案。内置设备驱动和开播控制保留在应用内。

[安装、授权与分发](starter/README.md) · [清单 Schema](manifest.schema.json) · [模块接口](#模块接口) · [运行边界](#运行边界)

## 五分钟试用

| 示例 | 源码与可安装包 | 演练时应看到的结果 |
| --- | --- | --- |
| 大额支持提醒 | [清单](examples/support.json) · [WAT](examples/support.wat) · [插件包](examples/support.dhplugin) | 输入礼物金额 29.99 时无输出，30 元时得到答谢提醒和上屏建议 |
| 弹幕提问箱 | [清单](examples/questions.json) · [WAT](examples/questions.wat) · [插件包](examples/questions.dhplugin) | 普通弹幕「下次什么时候直播？」成为私有提醒，普通问候被忽略 |

两个示例都在应用里。先安装，在「本机演练」输入虚构内容，无需开播或授予真实数据权限。模拟运行使用独立实例和已保存的短文本设置，按插件声明的权限展示私有提醒和待审核建议。只有声明昵称权限的插件能拿到虚构昵称。它不会把结果送进正式提醒、录制或 OBS。

## 制作自己的插件

1. 复制一个清单，换用自己的反向域名 ID、作者和说明。ID 至少两段，每段仅小写英文字母、数字或连字符。保持 ID 稳定，每次更新递增 SemVer 版本。应用版本范围使用 Rust `semver::VersionReq` 语法。
2. 用任意能生成无导入 WebAssembly 的工具实现下述三个导出。只声明必要的权限。说明里写清参数含义、单位和默认值。
3. 生成单文件包。已有 `.wasm` 时，需要 Node.js 20 或更高版本，保留本目录的 [打包工具](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/pack.mts) 和配套模块。打包、静态检查和签名不执行插件代码，输出路径需为新文件。

```sh
node sdk/pack.mjs pack my-plugin.json my-plugin.wasm my-plugin.dhplugin
node sdk/pack.mjs check my-plugin.dhplugin
```

使用 Mac 工具箱可以直接从 WAT 编译并核对模块入口。

```sh
./dhplugin sdk/examples/questions.json sdk/examples/questions.wat my-questions.dhplugin
./dhplugin --check my-questions.dhplugin
```

Node 工具检查清单结构、权限、规则与引用、大小、模块导入导出及签名。工具也会检查标准函数入口类型。兼容版本、实际授权、执行预算与真实事件以宿主为准。

## 发布与更新

首次发布时可生成专用 Ed25519 密钥。把私钥放在代码库和分享目录之外，妥善备份。只公开公钥、版本、权限说明和签名包。命令只在明确执行时创建新密钥。

```sh
node sdk/pack.mjs keygen "$HOME/.danmakuhime-publisher.pem"
node sdk/pack.mjs sign my-plugin.dhplugin my-plugin-signed.dhplugin "$HOME/.danmakuhime-publisher.pem"
node sdk/pack.mjs check my-plugin-signed.dhplugin
```

也可以将私钥路径作为 `pack` 的最后一个参数，一次完成打包和签名。签名覆盖规范化后的清单、权限与模块。宿主在首次安装时显示发布者公钥，主播应通过可信渠道核对。公开目录会核验登记的作者和撤回记录，未收录的包需另行核实来源。没有密钥找回服务。已签名版本只接受同一公钥签名的更新。未签名包允许手动安装，界面会提示风险。

格式 1 的包是 UTF-8 JSON，`wasm` 为标准 Base64，`publisher` 可省略。工具按照 `id, name, author, description, api, version, requires, permissions, wasm` 的顺序序列化无空格 JSON，权限按下表顺序排列并去重。签名消息为 ASCII 前缀 `DanmakuHime Extension v1\n`（末尾为换行字节）后接该 JSON 的 UTF-8 字节。公钥及签名编码为小写十六进制。安装页 SHA-256 指纹对包含可选 `publisher` 的规范化完整包计算，调整 JSON 缩进不会改变指纹。

安装前重新读取文件并核对预览指纹。0.5.3 更新和回退后均停用并撤销授权，可迁移同来源的兼容参数，保存上一个包与参数。插件包导出不含本机授权、参数或历史。个人备份单独加密。卸载影响该插件在本机所有账号和房间的记录，另存的文件继续保留。

## 权限和事件

至少需要一个输入权限和一个输出权限。未勾选的权限不会用于真实事件，即使清单中有声明。

| 权限 | 允许的内容 |
| --- | --- |
| `chat` | 当前主弹幕连接的普通弹幕正文 |
| `support` | 醒目留言正文、付费礼物名、大航海和对应金额 |
| `names` | 为已获准接收的事件添加昵称，最多 64 个字符 |
| `notes` | 返回主播私有提醒 |
| `highlight` | 提交一条候选文案。主播手动批准后由内置服务提交至 OBS 浏览器源 |

不传 UID、房号、账号凭据、文件路径或设备连接信息。弹幕正文和昵称本身可能含个人信息。用户参数 `setting` 为最长 120 个字符的本机字符串，切勿要求填写密钥。主连接切换后，已授权扩展会接收新房间的事件。切房、停用或暂停时清空旧实例和提醒。UID 为 0 的测试数据、断线回补以及其他平台的附加来源均不进入真实扩展流。

## 模块接口

| 导出 | 签名或类型 | 约定 |
| --- | --- | --- |
| `memory` | 线性内存 | 一个实例一块私有内存 |
| `input` | `() -> i32` | 初始化时返回至少 8192 字节可写区域的偏移 |
| `on_event` | `(kind: i32, length: i32, cents: i32) -> i64` | 宿主将 JSON 写入输入区后调用，length 是 UTF-8 字节数，金额以分计 |

`kind` 的取值为 1 普通弹幕、2 醒目留言、3 付费礼物、4 大航海。普通弹幕金额为零。正文最多 512 个字符，大航海正文为空。未授权昵称时省略 `name` 字段。示例输入如下。

```json
{"kind":2,"cents":3000,"content":"下次什么时候开播？","name":"小星","setting":""}
```

返回 0 表示忽略。其余返回值的高 32 位是输出内存偏移，低 32 位是响应 UTF-8 字节数。响应最多 2048 字节，仅接受下面两个可选字符串。每个字段最多 160 个字符，禁止控制字符。请使用 JSON 编码器或正确转义引用的弹幕文本。

```json
{"note":"有一条待回答的问题","highlight":"谢谢支持，稍后回答！"}
```

## 运行边界

- 单包最多 768 KiB，模块最多 512 KiB，0.5.3 版最多安装 32 个。宿主使用 wasmi 解释执行，禁止所有 imports，包括 WASI。线性内存最多 4 MiB，表最多 2048 项，递归深度最多 64。初始化和每次事件分别有 250,000 单位执行预算。
- 每个实例顺序处理事件，独立队列最多 16 条。过载会跳过并计数，私有提醒仅保留最近 40 条。请勿依赖此流记账或承诺逐条交付。
- 返回无效地址、输出格式错误、陷阱或执行预算耗尽会停止对应实例。修好后可更新包或手动重启。全局暂停跨重启保留。损坏的本地登记文件不会被自动覆盖。
- 扩展在应用进程内解释执行。限制覆盖客体代码、内存与开放的接口，未提供独立操作系统进程。第三方包应来自能核实的来源。
