# 从零做一个直播反馈插件

[下载 SDK v1 工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)，解压后进入 `DanmakuHime-Plugins` 目录。命令行只需 Node.js 20+。喜欢用编辑器写代码的作者可从 [TypeScript 模板](../TYPESCRIPT.md) 开始。

新项目的清单统一写 `sdk: 1`。命令行会生成适配桌面应用的安装包。下文两个项目可任选其一。

[剪辑交接、常客统计、设备巡检、耳返和计时示例](../STUDIO.md)适用于 0.5.4 及以上的兼容桌面版。

开发者写清单，主播决定是否启用。这个例子不在应用的内置示例目录里。使用独立 SDK 即可制作和演练，安装需要兼容的弹幕姬应用。

## 先试用动态清单

[直播流程单](rundown.json)使用私有动态列表，无需编写模块。在 [在线演练台](https://libra-co.github.io/danmakuhime-plugins/#play/rundown) 或弹幕姬 0.5.2「插件实验室」选择该示例，先看三条安排，再试置顶、移除和撤销。点击「换场与迁移」可以检查升级旧记录和不同房间的数据隔离。

```sh
node sdk/pack.mjs init rundown dev.example.flow "我的署名" flow
node sdk/pack.mjs replay flow/manifest.json flow/replay.json --trace
node sdk/pack.mjs replay flow/manifest.json sdk/starter/rundown-state.json
node sdk/pack.mjs build flow/manifest.json flow/local.dhplugin
```

首次准备投稿时，还需编写 README.md 和 LICENSE。详见[作者工具](../PUBLISHING.md)。下面用一个更简单的反馈插件演示完整过程。

## 先试一遍

在解压后的工具箱根目录可直接用 Node.js 20 及以上版本。创建目录后，按需要修改你自己的 `manifest.json`。

```sh
node sdk/pack.mjs init avcheck dev.example.avcheck "我的署名" feedback
node sdk/pack.mjs replay feedback/manifest.json feedback/replay.json
node sdk/pack.mjs build feedback/manifest.json feedback/avcheck.dhplugin
node sdk/pack.mjs check feedback/avcheck.dhplugin
```

如需在多个频道收集反馈和填写排查记录，可改用 [跨台模板](../API.md)。

### 使用可选的 Mac 工具箱

如果手边有 Mac 工具箱 0.5.4，可以用其中的 `dhplugin` 检查打包结果。在公开工具箱 `DanmakuHime-Plugins` 根目录运行以下命令，把第一行的路径改为你已核验的本机工具路径。输出文件名需要尚未使用。这组命令使用内置的声音与画面反馈示例，只在本机模拟。

```sh
DHPLUGIN="/path/to/DanmakuHime-SDK/dhplugin"
node sdk/pack.mjs build sdk/starter/avcheck.json avcheck.dhplugin
"$DHPLUGIN" --check avcheck.dhplugin
"$DHPLUGIN" --simulate avcheck.dhplugin sdk/starter/replay.json
```

Mac 工具 0.5.4 只识别桌面包格式。遇到 `unknown field` 并指向 `sdk` 时，先用上面的 Node 命令打包，再把生成的 `.dhplugin` 交给 Mac。只改文件名无效。该版本的原生 `--simulate` 会执行包里的模块，请仅运行已信任的包。

检查 [演练事件](replay.json) 和结果中的 `cards`、`effects`。同一个事件编号只处理一次。同一个人重复发「没声音」，60 秒内只算一次，但也可以同时反馈画面问题。补回消息计入统计，不触发待办。

| 本次演练 | 预期 |
| --- | --- |
| 声音反馈 | 3 次 |
| 画面反馈 | 2 次 |
| 创建排查待办 | 4 条 |

将 `"settings": {"notify": false}` 添加到事件文件的顶层，与 `events` 并列。再次演练，两个计数不变，待办为空。演练输出的是规则建议。真实连接还会执行动作冷却，默认同类待办 30 秒内只提醒一次。

## 改成自己的插件

1. 复制[源清单](avcheck.json)。把 `id` 换成自己的稳定标识，更新作者、名称和说明。首次分发前选择支持的应用版本范围。这个例子限定 0.5.x。
2. 在 `fields` 里修改口令，在 `widgets` 中定义统计，在 `rules` 声明触发条件。设置、组件、规则的 ID 不能重名。用 `places` 推荐显示位置，主播能调整布局。
3. 本例只声明 `chat`、`identity`、`storage`、`widgets`、`tasks`。匿名身份只用于逐人限频。插件不会读取昵称、操控推流或连接外部服务。反馈来自观众的文字，不能代替设备状态检测。
4. 使用独立文件名重新打包，演练正常、重复、补回和关掉提醒的情况。用 [Node 工具签名](../README.md#发布与更新) 时请另存私钥，签名后运行 `node sdk/pack.mjs check 新包.dhplugin`，然后[重放最终安装包](../DEBUGGING.md)。
5. 登录后，在「偏好设置 → 管理与更新 → 扩展与诊断 → 安装本地插件」选择包。核对来源、版本和权限，先试运行。新装和更新后默认停用。授权并启用后，主房间的新弹幕才进入插件。仅自己查看时无需向 OBS 公开组件。
6. 分发 `.dhplugin` 文件、兼容版本、权限说明和可核对的公钥。升级须保持 ID 和发布者，递增版本号。不要发送私钥、账号凭据、真实聊天记录或个人配置。

## 如何判断一个想法能不能实现

| 想做的事 | 当前支持范围 |
| --- | --- |
| 口令、签到、报名、计时、榜单、私有提醒和待办 | 使用清单和宿主计数。可用可选的无导入 WebAssembly 模块选择已声明规则 |
| 定制面板、OBS 展示、动效 | 使用宿主的字段、按钮、计数、排行、进度和内置动效。不给插件注入网页或新开原生窗口的入口 |
| 连接 OBS、VTube Studio 或外部文字服务 | 只能请求已定义的动作。设备目标由主播配置。外部文字服务须逐次确认，结果供主播查看 |
| 在已连接的额外频道收集互动 | [SDK v1](../API.md) 支持已授权来源的弹幕与部分支持事件，连接变化需要重新授权 |
| 新增直播平台、编写采集或音频滤镜 | 当前 SDK 没有这些接口。内置平台、采集和推流模块由应用维护 |

完整事件、字段、权限与限制见 [规则与组件](../RULES.md)。工具箱内的 `sdk/types.d.ts` 是可单独使用的清单与数据格式类型声明。应用内部的 IPC、数据库和事件总线不属于对外 API。
