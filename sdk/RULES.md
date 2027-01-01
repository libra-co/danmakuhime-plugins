# 规则与组件

扩展作者在清单里声明事件、设置、计数方式、界面组件和允许请求的动作。宿主负责读事件、保存状态、展示界面和调用设备。简单插件只需写 JSON。需要自己判断消息时，可以加一个 WebAssembly 选择器。

[类型定义](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/types.ts) · [JSON Schema](manifest.schema.json) · [第三方插件入门](starter/README.md) · [旧包兼容说明](README.md)

## 十个规则示例

下表保留了桌面包格式 2 的原始示例，方便与已安装的版本对照。新插件请使用 [SDK v1 模板](starter/README.md)。复用下表的规则前请先核对[迁移说明](COMPATIBILITY.md)。

| 源文件 | 安装包 | 演练验收 |
| --- | --- | --- |
| [每日签到](examples/checkin.json) | [checkin.dhplugin](examples/checkin.dhplugin) | 两名同昵称的观众各得一分，第一人再签到不重复计分 |
| [礼物目标条](examples/goal.json) | [goal.dhplugin](examples/goal.dhplugin) | 65 元礼物、重复的同一条记录、补回的 35 元礼物合计 100 元，补回时不重复提醒 |
| [房管切场景](examples/director.json) | [director.dhplugin](examples/director.dhplugin) | 相同口令由普通观众和房管分别发送，只生成一次切场请求 |
| [一起专注](examples/focus.json) | [focus.dhplugin](examples/focus.dhplugin) | 从“开始专注”到“结束专注”经过 1500 秒，重复开始不重置计时 |
| [弹幕抽选](examples/draw.json) | [draw.dhplugin](examples/draw.dhplugin) | 三次报名共两个人，主播确认后从剩余报名者中抽一人 |
| [星光欢迎](examples/party.json) | [party.dhplugin](examples/party.dhplugin) | 达到门槛的真实礼物提出爱心动效请求，补回礼物不播放 |
| [红蓝应援赛](examples/rally.json) | [rally.dhplugin](examples/rally.dhplugin) | 分队计分，红队两分、蓝队一分 |
| [点亮灯塔](examples/beacon.json) | [beacon.dhplugin](examples/beacon.dhplugin) | 三点能量达标，只产生一次私有提醒 |
| [虚拟形象打招呼](examples/avatar.json) | [avatar.dhplugin](examples/avatar.dhplugin) | 只产生一次已绑定热键请求，演练时不会触发设备 |
| [流光应援](examples/aurora.json) | [aurora.dhplugin](examples/aurora.dhplugin) | 依次得到流星与极光请求 |

另有两个兼容桌面包格式 1 的示例。所有包都是普通文件。打包和分发其他插件无需改应用源码。应用内示例入口只用于让新用户试用。

## 构建、演练和分发

在解压后的 `DanmakuHime-Plugins` 目录执行。只用 Node.js 20+ 就可以完成打包和签名。输出文件不能已存在。

```sh
node sdk/pack.mjs build sdk/examples/checkin.json /tmp/my-checkin.dhplugin
node sdk/pack.mjs check /tmp/my-checkin.dhplugin
```

需要验证签名包或选择器时，可直接[用 Node 或浏览器演练交付文件](DEBUGGING.md)。声明式示例可以运行 `node sdk/pack.mjs replay /tmp/my-checkin.dhplugin sdk/examples/replay.json --trace`。

可选的 Mac 工具箱包含与宿主使用相同模块校验和规则引擎的 `dhplugin`。在安装前，先用它检查模块入口并在内存数据库重放[模拟事件](examples/replay.json)。

```sh
./dhplugin --check /tmp/my-checkin.dhplugin
./dhplugin --simulate /tmp/my-checkin.dhplugin sdk/examples/replay.json
```

演练以固定的北京时间零点开始。模拟身份仅用于演练。最近计时区间的 key 使用稳定的 demo 序号，便于比较不同运行结果，不能用于撤销真实记录。事件可带 after，表示距起点的秒数，最大 86400。演练最多接收 50 条事件，使用声明的权限、模拟身份和全新的计数表，忽略重复的演练事件编号。输出包括组件的最终值和规则提出的动作。演练不连接外部服务，不会启用本场授权，也不会发出真实命令。服务是否在线、实际设备响应、冷却和房间归属需要另行验证。

演练事件必须包含 `kind`。可选 `event_id`、`after`、`viewer`、`role`、`content`、`cents`、`count` 和 `recovered`。`button` 的 `content` 应填按钮规则 ID。`viewer` 是模拟用代号。启用昵称权限时模拟昵称固定为「演练观众」。可通过[模拟控制事件](DEBUGGING.md#检查状态与迁移)指定虚构账号、房间和场次并逐条检查结果。模拟代号与真实账号、等级无关。请按时间顺序提供事件。

使用[工具箱的签名命令](README.md#发布与更新)。声明式插件可直接运行 `node sdk/pack.mjs build manifest.json new.dhplugin /path/to/publisher.pem`。签名覆盖对应的桌面包格式前缀、清单、权限、模块及声明。顶层字段顺序见 [打包工具](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/pack.mts)，纯声明包的 `wasm` 为一个空字符串，`program` 中的对象键递归排序。首次安装仍须核对公钥。不要发布私钥或登录信息。

## 清单和事件

填写插件 ID、版本、应用版本范围、`sdk: 1` 和 `program`。本页保留的历史示例使用桌面包格式 2。新项目请从 [SDK v1 模板](starter/README.md) 起步。字段、组件和规则的 ID 共用一个命名空间，只接受小写英文字母、数字、下划线，最长 40 字符。更新时保持 ID 和单位语义稳定，改变计数含义时应使用新 ID。

| 权限 | 可用内容 |
| --- | --- |
| chat | chat 普通弹幕 |
| support | superchat 醒目留言、gift 金瓜子礼物、guard 大航海，金额为分，礼物含数量 |
| presence | enter 进入房间、follow 关注 |
| lifecycle | connect 和 disconnect 表示本次连接的建立与结束，start 和 stop 来自场次记录 |
| timer | timer，设置 every 的秒数为 10 至 86400，仅在连接期间运行 |
| controls | button，使用 label 定义在「互动扩展」显示的按钮 |
| identity | 在本次安装、当前账号和当前房间内稳定的匿名观众编号 |
| names | 读取用户昵称。关闭后排行使用代号，保留积分 |
| roles | 允许读取主播、房管、普通观众身份，以及有记录时的用户等级、勋章等级或大航海级别 |
| storage、widgets | 本地持久计数和标准组件。排行还需要 identity。展示到 OBS 前要由主播手动确认 |
| notes、tasks | 分别通过 note 和 task 创建私有提醒与待办 |
| highlight、reply、speech | 请求上屏、发送一条弹幕、加入语音队列 |
| obs、vts | 请求 scene 切场景、vts 激活 .exp3.json 表情文件，必须绑定身份、完整口令和固定目标 |
| vts_hotkey | 请求 vts_hotkey 触发当前模型的热键，权限和目标独立于表情文件。仅主播或房管的完整口令可触发 |
| animation | 请求宿主内置的 sparkle、hearts、confetti、comet 或 aurora，主播需在当前场次打开动效，遵守公开展示和自动操作开关 |
| service | 仅在主播逐次批准后，由宿主向主播填写的 HTTPS 网关发送已预览的文字 |

主房间的已记录事件包含匿名化的事件编号、房间、场次、Unix 秒级时间戳、类型、正文、数量、金额以及是否属于补回或追赶。原始账号 UID 不会传入插件。房管等资格取自主房间事件，缺少身份的消息不能触发受保护的设备动作。

## 设置、计数和动作

- 0.5.1 版最多安装 32 个包，每包上限 768 KiB。主房间的事件可用于规则。如需其他频道、面板、私有数据和服务回执，使用 [SDK v1](API.md)。
- `fields` 最多 12 项。每项包含 id、label、kind、default。text 限 80 字符，number 为正整数，money 使用整数分保存、界面以元编辑，两者的存储值均限 1 至 100000000，toggle 为布尔值。配置不能用作密钥库。
- `widgets` 最多 6 项。kind 选择 counter、progress、ranking，unit 选择 count、cents 或 points，计时排行还可选 seconds。进度组件的 goal 引用数字或金额设置，例如 `"$target"`。
- `rules` 包含 1 至 24 条规则。on 选择事件，equals 指定完整文本或引用设置。role 可以限定 owner 或 moderators，后者允许主播本人。enabled 引用开关控制整条规则，notify 只控制动作。
- metric 指向组件，add 选择 one、count、cents、数字设置引用或 read。read 读取当前累计值。排行可用 once 指定 day（北京时间自然日）或 session。进度组件可使用 reached 在首次跨过目标时发出提醒。
- 排行可声明 period 为 day 或 session 来隔离累计值。省略时跨场累计。以 seconds 为单位的排行需各有一条 begin 和 finish 规则，要求不同的完整弹幕口令。只对同一连接、同一场次内的新消息计时，最长 24 小时。断开、重启和暂停后需要重新开始，补回事件不启动计时，跨日按北京时间拆分。一项计时可以定义多条 begin 和 finish。专注示例用 finish 结算到暂停的时间、begin 从继续口令起重新计时，暂停期间不累计。每个组件在账号和房间内只保留最近 128 条可纠正区间，主播可以查看本场最近 10 条并撤销，公开组件不包含明细。
- draw 仅用于每人本场一次、口令报名的免费排行。抽选由主播确认，宿主检查报名数和已抽数，抽过的人不再参加。抽选结果只在本机保留，组件显示最近十位。
- minimum 接受金额设置引用，筛选支持事件。member_cooldown 按规则和观众限制触发间隔（1 至 86400 秒），需要 identity 和 storage。它与动作全局冷却独立。
- effect 指定动作，text 支持 `{name}`、`{text}`、`{value}`、`{yuan}`、`{count}` 与设置字段名。替换仅执行一次。设备目标只能引用本机文字设置，观众不能通过弹幕拼接新目标。cooldown 单位为秒。
- 服务接口接收单次 JSON POST `{"text":"已核对的文字"}`，返回 `{"text":"私有结果"}`，响应上限 16 KiB。主播可以在确认界面提供单次 Bearer 凭据。应用禁用跳转，不把凭据交给扩展。对接翻译或 AI 服务需要由可信网关实现这一接口。

## 推荐工作台位置

`program.places` 是可选对象。原有包可以继续在互动扩展和直播组件中使用。以 [礼物目标条](examples/goal.json) 为例，在 `program` 中加入以下字段。

```json
{
  "places": {
    "tasks": ["preview"],
    "sidebar": ["fund"],
    "summary": ["fund"]
  }
}
```

| 位置 | 可以引用 | 主播看到的内容 |
| --- | --- | --- |
| `tasks` | 组件或 `on: "button"` 规则 | 本场待办中的读数或手动按钮 |
| `sidebar` | 组件 | 「实时弹幕 → 自选 → 直播组件」中的当前值、目标进度或排行 |
| `summary` | 组件 | 下播收尾只读的本场新增值 |

每个位置最多三个不同 ID。跨位置可重复引用同一个组件。拼错的名称、未声明的 ID、重复 ID、把按钮放到副屏或总结页，都会在打包或安装时被拒绝。宿主渲染所有控件，不执行插件提供的界面代码。显示偏好按插件和清单摘要保存在本机，待办与副屏默认关闭，已声明的只读总结默认显示。

展示位置没有附带授权。按钮仍由宿主核对本场目标、插件摘要和有效权限。统计按参与的连接与直播标识累计，忽略开播前、下播后或已删除连接的记录。下播后只返回当前仍启用的插件所声明的组件，不向插件发送场次标识、原始记录、文件名或配对信息。轻量开播只允许有 `widgets` 授权的 `progress` 金额目标作为进度来源，主播需在采集页面另行确认输出位置。

## 可选 WebAssembly 选择器

`node sdk/pack.mjs pack manifest.json selector.wasm output.dhplugin` 会把模块与规则一起打包。使用 memory、input 和 on_event 导出约定。规则包以 `on_event(0, length, 0)` 调用，输入是 `SelectorInput` 的 UTF-8 JSON，返回值高 32 位为响应偏移，低 32 位为长度。响应为规则 ID 的 JSON 数组，例如 `["join"]`，返回 0 表示忽略事件。宿主还会检查规则的事件、口令、权限和角色，模块不能改写动作目标。

输入区上限 8192 字节，响应区上限 2048 字节。模块上限 512 KiB，私有线性内存最多 4 MiB，禁止外部导入。不要依赖实例内存跨连接保存状态。

## 一致性和边界

主连接记录先进入 SQLite。每个扩展按安装、账号和房间维护游标。每页最多读 128 条，累计值、去重键、场次新增和游标同时提交。主程序过滤掉的测试事件或房间断线期间平台没能补回的内容没有可靠记录，扩展无法恢复它们。同一条本地记录只处理一次，平台若将同一笔交易写成两条不同记录，仍依赖上游去重。

首次启用、重新启用或新增授权时，扩展从授权当时的记录位置开始处理。修改普通设置前先按原设置结算已写入的记录。全局暂停会保留暂停前尚未处理的记录，跳过暂停期间的记录。快速切房时会继续结算上一间直播间的统计。回补及延迟追赶更新统计，不重放过去的对外动作。

计数器清零前会检查同步进度。若仍有记录待处理，请等待同步完成后重试。清零会一并清理关联的去重键，已保存的场次增量保留。停用保留本地累计，卸载清理该插件数据。独立导出的插件包不含用户设置和累计值。

服务与设备动作要求登录主播本人、处于当前直播、允许公开展示和自动互动。默认逐条确认，只有固定场景、表情文件或模型热键可以由主播单独开启本场自动执行。换房、重连、暂停、停用和下播会撤销临时授权。OBS 和 VTS 在连接认证后、发送动作前会再次核对授权。已发送的动作无法撤回。
