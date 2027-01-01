# SDK v1 接口

适用于弹幕姬 0.5.1 及以上兼容版本。可以从[在线演练台](https://libra-co.github.io/danmakuhime-plugins/#play)开始，或下载[离线工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)，在解压目录使用 Node.js 20 及以上版本。无需安装依赖、登录直播账号或取得桌面端源码。

[基础规则与组件](RULES.md) · [类型声明](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/types.ts) · [JSON Schema](manifest.schema.json) · [升级说明](COMPATIBILITY.md) · [提交市场](PUBLISHING.md)

使用右键消息、快捷键、跨插件转交、社交事件、环形进度、受控动效或随包演练时，请声明 `>=0.5.3, <0.6.0`。见[直播联动与随包演练](WORKFLOWS.md)。

详见 [TypeScript 开发](TYPESCRIPT.md)。站点、命令行和独立 SDK 共用清单校验、权限检查、诊断与回放逻辑。

## 第一个插件

以下命令在新的文件夹里创建「跨台反馈台」副本，模拟一场直播，检查结果，再生成未签名的本地测试包。把示例编号和作者换成自己的。工具不会覆盖已有目录或安装包。

```sh
node sdk/pack.mjs init signals dev.example.feedback "开发者" feedback
node sdk/pack.mjs replay feedback/manifest.json feedback/replay.json
node sdk/pack.mjs build feedback/manifest.json feedback/local.dhplugin
node sdk/pack.mjs check feedback/local.dhplugin
```

在兼容的弹幕姬中打开「偏好设置 → 管理与更新 → 扩展与诊断 → 安装本地插件」，选择 `feedback/local.dhplugin`。先试用，核对权限，再安装并启用。打开「互动扩展」查看结果。测试包未经签名，请只安装自己构建或已核实来源的文件。真机计数需要已连接的来源。

只想演练时，0.5.2 起可免登录进入「插件实验室」。打开刚生成的 `feedback/local.dhplugin`，再导入 `feedback/replay.json`。保留 `manifest.json` 供 SDK 编辑和打包。见[让桌面端重放同一批输入](DEBUGGING.md#把同一场演练带到-mac)。

以下数字对应通用的 16 条基础输入。网站和脚手架会按模板补充事件与断言。跨台反馈台多了一条「画面卡」，最后声音和画面各 2 次。双选互动板多了两次参与，最终各 2 票。脚手架还会按需补充拒绝和恢复授权的检查。

| 模板 | 能练习的功能 | [演练数据](recipes/replay.json)的预期结果 |
| --- | --- | --- |
| [signals](recipes/signals.json) | 同时处理主房间和额外频道，手动记录处理结果 | 声音 2 次，画面 1 次。OBS 面板只有两项计数 |
| [votegrid](recipes/votegrid.json) | 开关、双进度条、按用户限频 | 暂停期间不计数，两边各 1 次 |
| [interpreter](recipes/interpreter.json) | 选择译入语言、手动请求和回执 | 译文计数为 1，私有面板显示模拟译文 |
| [copilot](recipes/copilot.json) | 将主播输入交给自选服务，保留草稿 | 生成服务请求，模拟返回的文字只进工作台 |
| [backers](recipes/backers.json) | 合并不同平台的支持消息 | 主房间和其他频道各 1 条，保留独立计数 |

## 事件与授权

新源清单填 `"sdk": 1`，`requires` 推荐 `>=0.5.1, <0.6.0`。基础能力沿用[规则与组件](RULES.md)中的字段、规则、计时、设备目标、去重和位置约定。全局唯一的字段、组件、规则、面板和服务 ID 由 1 至 40 位小写字母、数字或下划线构成。声明需要的权限，主播可以拒绝未被规则要求的附加信息。

| 新权限 | 用法 | 授权范围 |
| --- | --- | --- |
| `source_chat` | `on: "source_chat"` | 允许的额外频道的新弹幕 |
| `source_support` | `on: "source_support"` | 允许的额外频道中，已被适配器识别为醒目留言的支持消息 |
| `private_data` | `program.data` | 当前插件的本机数据 |
| `panels` | `program.panels` | 主播面板。公开区块还需 `widgets` |
| `service_result` | `on: "service_result"` | 本插件一次获准请求的文本回执，发起请求还需 `service` |

先在「多来源消息」连接额外频道，再到「已安装」逐个选择。只有选中后新收到的消息会进入插件。重连、改绑或撤权后需重新选择。额外来源可以独立于主房间运行，使用单独的本机存储范围。连接主房间后切换到该账号和房间的范围。

`platform` 可筛选 `bilibili`、`twitch`、`youtube`。输入含平台名、插件范围内的来源代号、最多 512 字符正文与事件代号。仅在授予 `identity` 或 `names` 时分别提供匿名用户代号或昵称。不同平台的金额没有统一折算，额外来源只计次数，不推断房管身份。额外来源可以更新统计、记录数据、提出私有提醒、待办和服务请求，不能直接执行设备或公开动作。平台实际能提供的消息种类取决于连接方式。

## 面板与 OBS

在 `program.panels` 声明最多 4 个面板。每个面板 1 至 4 列，1 至 16 个区块。颜色用 `#RRGGBB`。每块的 `label` 为静态文字，`span` 默认为 1 且不超过列数。

```json
{
  "id": "desk", "title": "本场反馈", "columns": 2, "accent": "#7565DF",
  "blocks": [
    {"kind":"value","label":"声音反馈","metric":"audio","public":true},
    {"kind":"value","label":"画面反馈","metric":"video","public":true},
    {"kind":"data","label":"我的记录","key":"memo","span":2},
    {"kind":"input","label":"写下结果","rule":"memo_input","span":2}
  ]
}
```

- `text`、`badge` 用于标题和提示。`value` 连接任意统计，`bar` 连接进度条，`ranking` 连接排行榜。最多显示五名。
- `button` 连接 `on: "button"` 的规则。`input` 连接同类且标记 `form: true` 的规则。提交内容为 1 至 256 个非控制字符，在事件的 `input` 字段和模板的 `{input}` 中读取。操作需要 `controls`。
- `data` 显示指定私有键的值。输入、按钮、私有数据一律不可公开。宿主单独构造 `overlay`，仅含标明 `public: true` 的展示块。主播在「直播组件」预览并确认后，OBS 主浏览器源才会收到内容。公开排行可能包含昵称。
- 将面板 ID 放入 `places.tasks` 或 `places.sidebar` 可推荐主播放到待办或只读副屏。`summary` 仅接受统计组件。宿主渲染控件，插件不提供 HTML、JavaScript、CSS、远程 iframe 或任意系统窗口。

## 动态清单与条件按钮

从[直播流程单完整清单](starter/rundown.json)起步。源清单使用 `"sdk": 1` 和 `"requires": ">=0.5.2, <0.6.0"`，声明 `panels`、`private_data` 和 `controls`。下面是三个面板区块的示例。

```json
[
  {"kind":"list","label":"接下来","key":"items","actions":["first","up","down","remove","undo"]},
  {"kind":"input","label":"添加安排","rule":"add"},
  {"kind":"button","label":"暂停添加","rule":"pause"}
]
```

- `key` 指向本插件在当前账号和房间的私有数组，最多 32 行。可用字符串或带 `text`、`detail` 的对象。宿主只投影行标题与说明。列表和按钮无法声明 `public: true`。
- `actions` 可省略实现只读列表。`first` 置顶，`up`、`down` 移动一位，`remove` 移除。`undo` 需配合至少一项修改操作，能撤销最后一次行操作。再次编辑、改写列表、切换范围或重新加载后旧操作失效。行操作由宿主核对当前安装、面板、列表快照和场次后执行。
- 列表组装可以使用 WebAssembly 的结构化写入，也可以将 `write.op` 设为 `append`，自动取事件正文或手动表单输入。目标键必须对应 `list`。列表已满时不会覆盖旧行。缺少键或显式的 `null` 表示空列表。已有值为其他非数组类型时禁止追加，须先修正迁移或写入逻辑。表单不得只含空白，也不能含控制字符。
- 手动按钮可声明 `disabled_when`。例如 `{"key":"paused","equals":true}` 表示已暂停时不可添加。`when` 不满足或 `enabled` 对应的开关关闭时，同样会禁用按钮。宿主收到操作时会再次判断。
- 规则、声明式界面和控制事件的完整示例见[六步演练](starter/rundown-replay.json)。[状态检查](DEBUGGING.md#检查状态与迁移)可以直接验证迁移、列表顺序与分场数据。

## 私有数据与规则

声明 `"data": {"version":1,"quota":4096}`。每个安装实例、账号和房间独立保存 JSON 对象，每个范围最多 256 个键和 128 至 32768 字节的自定配额，单个安装总计最多 2 MiB。尺寸按紧凑 JSON 的 UTF-8 字节数计算。用于保存状态和备注，不能充当凭据库。停用后可在设置中清除所有范围的私有数据，积分与直播记录保留。迁移与回退详见[兼容性](COMPATIBILITY.md)。

```json
{"id":"memo_input","on":"button","label":"保存备注","form":true,
 "write":{"key":"memo","op":"capture"}}
```

`write.op` 支持 `set`（提供非空 JSON 值）、`capture`（表单输入或事件正文）、`increment`（安全整数增量）、`append`（追加列表）和 `remove`。条件 `"when":{"key":"paused","equals":null}` 仅在值为空或不存在时满足。按声明顺序处理规则。同一事件里，后续规则可读到先前写入。模板可使用 `{data.memo}` 和 `{platform}`。私有值和表单输入只可用于本地提醒、待办或逐次确认的服务。请勿写入密钥或账号信息。

主房间游标、计数与私有写入在同一事务中提交。配额或迁移失败时保留原数据。补回事件可计入统计，不写私有数据，也不发送服务请求。额外来源只处理已授权的在线消息，不承诺断线补回。

## 翻译、AI 与其他服务

在 `program.services` 声明不超过 4 个用途。支持 `translate`、`assistant`、`custom`。只有翻译需要 `language`，其值必须引用本地文本设置。请求和回执通过同一服务 ID 绑定，见[翻译例子](recipes/interpreter.json)。

```json
{
  "services": [{"id":"draft","kind":"assistant","label":"准备回答"}],
  "rules": [
    {"id":"ask","on":"button","label":"生成草稿","form":true,"effect":"service","service":"draft","text":"{input}"},
    {"id":"answer","on":"service_result","service":"draft","write":{"op":"capture","key":"reply"}}
  ]
}
```

此片段还需要绑定 `ask` 的输入框、数据定义和权限。主播查看将要发出的文字，再选择协议、可信地址和必要参数。插件无法指定 URL、请求头或凭据。主播必须逐条确认，批准后不自动重试。暂停自动互动、切换来源或停用插件时，未完成的任务会失效。已经交给服务的内容无法收回。返回值只能触发本机数据、统计、提醒或待办，不能递归发请求。

- 文本接口采用 HTTP POST 和 JSON。请求形如 `{"version":1,"task":"translate","language":"简体中文","text":"Hello"}`。非翻译任务省略语言。成功响应形如 `{"text":"你好"}`。
- 兼容 Chat Completions 时填写完整路径和模型名。宿主发送 `model`、`stream:false`、用途说明和一条用户消息，读取 `choices[0].message.content`。不要填写只到域名的地址。
- 外部连接要求 HTTPS，可填写一次性 Bearer 凭据。本机 HTTP 必须显式启用，仅支持 `http://127.0.0.1:端口/路径`，端口至少 1024，禁止携带凭据。地址不能含查询串、片段或用户凭据，宿主不跟随重定向。
- 请求审批有效期 120 秒。连接限 5 秒，请求总时限 15 秒，响应最多 64 KiB。文字最多保留 512 字符，控制字符替换为空格。请求模板渲染后最多 160 字符，以确认页内容为准。结果只作为文本使用。

从 0.5.3 起，主播可选择在本机保存当前插件、服务编号和用途对应的协议、地址与模型。预设不能保存请求内容和一次性凭据，不能绕过逐次确认。使用预设会清空已输入的凭据，可选择「忘记预设」。请勿在 URL 路径或模型名里放秘密信息。

### 在自己的 Mac 验证服务

执行 `node sdk/gateway-example.mjs`，在已连接房间的弹幕姬里使用「回复草稿助手」。输入一段测试文字后，从扩展待办选择「弹幕姬文本接口」和「访问本机 HTTP 服务」，填写 `http://127.0.0.1:18762/text`。确认后应在面板看到本机示例草稿。示例只验证协议，不调用模型，完成一次有效请求后退出。也可按 Control+C 结束。

## WebAssembly 选择器

选择器沿用[导出约定](RULES.md#可选-webassembly-选择器)，不允许导入。线性内存最多 4 MiB，模块最多 512 KiB。输入指针后必须预留至少 48 KiB，返回 JSON 最多 16 KiB。宿主向 `on_event(0, length, 0)` 提供 `{event,settings,data?}`。仅声明并获准使用私有数据的插件可以看到本范围的快照。回执或来源与订阅不匹配时不会交给模块。

可以继续返回规则 ID 数组，也可返回 `{"rules":["main_audio"],"data":{"put":{"levels":[1,2,3]},"remove":["old"]}}`。每次最多修改 32 个不重复的键，写入受配额检查。至少一条选中规则通过事件、身份、条件、冷却和去重检查后，宿主才应用一次数据修改，然后执行规则自己的写入。返回 0 表示忽略事件。模块不能创建任意动作、改写目的地或自行发起网络请求。

使用[调试安装包](DEBUGGING.md)或 `node sdk/pack.mjs replay 包名.dhplugin sdk/recipes/replay.json --allow-wasm --trace` 回放自己信任的选择器。使用与规则匹配的事件文件。所有演练均使用模拟回执，不会提交真实服务请求。发布前可用 `node sdk/pack.mjs budget 包名.dhplugin 演练.json --allow-wasm` 进行[解释器预算检查](DEBUGGING.md#可选的-webassembly-预算检查)，需要 Rust 和 Cargo。
## 工作台扩展

0.5.4 本机验收版增加六项受控能力。请阅读[工作台开发与回放](STUDIO.md)，核对授权、事件结果、动态按钮、跨插件转交和副作用边界。
