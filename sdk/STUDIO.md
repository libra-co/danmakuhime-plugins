# 用两个插件完成一次主播交接

本页对应 SDK v1 和 0.5.4 本机验收版。请将新能力的 `requires` 写成 `>=0.5.4, <0.6.0`。下载前核对实际客户端版本。独立工具箱可用 Node.js 20 及以上版本运行，全部演练使用模拟数据。

## 十分钟跑通剪辑建议

在工具箱根目录执行以下命令。生成的两个项目分别有独立的插件编号，可以独立修改和打包。

```sh
node sdk/pack.mjs init producer dev.example.producer "导播" sender
node sdk/pack.mjs init clipdesk dev.example.clips "剪辑" receiver
node sdk/pack.mjs watch sender --once
node sdk/pack.mjs build sender/manifest.json sender.dhplugin
node sdk/pack.mjs build receiver/manifest.json receiver.dhplugin
node sdk/pack.mjs flow sender.dhplugin receiver.dhplugin sdk/flow.json
```

预期共 6 步。普通观众说「留片」不会入队。房管说同样的话，产生第一项请求。模拟主播转交，接收方生成私人任务。即使两分钟后仍能完成，发起方收到完成回执。第二条未确认转交到期会失效。

打开桌面「插件实验室」或工具箱网站的「调试安装包」，展开「双插件联动演练」。可以选择同一份练习、改用自己的文件，或试试队列刚好满时的替换和拒绝。界面只接收声明式插件。含模块的文件请先核实出处，再在本机命令行追加 `--allow-wasm`。

在实际工作台，房管协作台不能自己选择接收方。主播核对原文后可收为私人待办，或先提出标记请求。选择后者还要在「需确认」里确认一次，才会写入本场时间线。插件不能自行保存视频文件。

## 六项受控权限

| 权限 | 可实现的操作 | 谁决定、结果在哪里看 |
| --- | --- | --- |
| `timeline` | 请求 `marker`，标记一段直播的时间点 | 主播在已登录的当前主房间逐条确认。右键标记沿用所选消息的时间。复盘里可查看和删除 |
| `replay` | 请求 `save_replay`，另需 `timeline` | 本人正在直播，公开输出与自动互动可用时由主播确认。需要已启用的 OBS 回放缓冲。先写标记，再请求保存和关联 |
| `devices` | 订阅 `devices`，查看节目和输出状态 | 本场单独授权，每 5 秒共用一次检查，状态发生变化时推送。停止读取后面板可能保留上次快照 |
| `audio_route` | 请求 `routed_speech`，另需 `speech` | 主播选择本场输出，再确认每条播报。切换或解除设备使旧授权失效。仅在本人直播和相应开关允许时提交 |
| `history` | 一次性接收 `history` 汇总 | 主播指定今天、近 7、30 或 90 天。按北京时间整日统计当前账号、当前房间，截止到请求时刻 |
| `receipts` | 订阅本插件的 `receipt` | 可以更新本地状态，无法查看其他插件的队列、数据或服务响应。转交只反馈关联的结果 |

[完整能力索引](capabilities.json)和[公开类型](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/types.ts)列出输入、动作、字段和权限。宿主继续持有账号、令牌、推流密钥、原始记录、文件路径和设备连接。订阅状态不授予控制权。断线、账户或场次改变、停用与重启后，都要重新核对本场授权。停止授权不能撤回已经交给外部系统的动作。

## 六个可修改的插件

- [剪辑标记台](starter/clipdesk.json)演示右键、房管口令和回放请求。可在标记或回放规则上写 `"clip":{"before":25,"after":15}`，表示建议取标记前 25 秒、后 15 秒。各为 0 至 600 的整数且不能同时为零。复盘仍可按自己的时长选入。OBS 保存的是执行时的缓冲区，建议时长不会改变缓冲区大小。
- [房管协作台](starter/producer.json)演示转交主题和回执。发起规则设置 `topic`，值为 `clip`、`question`、`thanks` 或 `request`。在 `places.actions` 对应的输入规则声明相同主题，才能收到结构化信息。未声明主题的接收方仍只接收正文。
- [设备巡检板](starter/watchdesk.json)演示变化通知。事件 `content` 是可读摘要。`details` 提供 `connected`、`scene`、`streaming`、`recording`、`paused`、`buffer`、`camera`、`browser`。未连接时不要根据其他布尔值推断录制已停止。
- [耳返提醒](starter/earpiece.json)演示将房管提醒分流到指定设备。授权前可刷新和核对设备名称，未选择设备时不播放。分流使用 Mac 系统语音。播放时再次核对设备编号和名称，接收方插件无法读取设备名称。耳机若被录音或混音软件采集，声音仍可能传给观众。
- [常客与贡献](starter/loyalty.json)演示回访与支持汇总。`details` 提供 `days`、`viewers`、`returning`、`chats`、`cents` 和 `leaders`。只统计有用户编号的弹幕或付费支持，跨两个及以上自然日视为回访。礼物只计金瓜子，另计醒目留言和大航海。支持额按本机记录统计，不代表结算收入。排行按支持额、活跃天数、弹幕数排序，最多 20 人，需 `identity`，可选 `names`。写入 `op: "leaders"` 将用最新排行替换本地列表。账号或房间的历史不完整时只汇总现有记录。
- [环节倒计时](starter/stageclock.json)展示动态按钮。规则的 `write` 使用 `op: "countdown"` 和 1 至 86400 的整数秒数，将截止时间写入本机键。私有按钮区块可用 `indicator` 指向该键，以 `display: "countdown"` 显示剩余时间，或用 `display: "status"` 显示状态。计时归零不会自动执行其他动作。

## 交付结果与隐私

结构化接收时，按钮事件的 `input` 是确认过的正文，`details` 包含 `topic`、`at`、`count` 和 `reference`。时间是 Unix 秒，引用只用于这次请求，不提供原观众身份。受理动作只可写本机数据、统计、`note`、`task`，或在 `clip` 主题下提出待确认的 `marker`。不允许连锁外发、直接保存回放或自行选择下一插件。

需要按口令回看历史的插件可声明 `{"id":"daily","on":"history","daily_keyword":true,"write":{"key":"attendance","op":"capture"}}`。同样需要 `history`，写入面板还要 `private_data`。主播每次选择口令、时间范围与分值。宿主在本机按完整口令过滤，忽略首尾空白。同一账号的同房间、同一观众每天只计一次，不会改动已有签到积分。插件无法指定过滤条件，也收不到所选口令。

补算消息的 `details.mode` 为 `daily_keyword`。其中 `chats` 为命中弹幕数，`checkins` 为去重后的人次，`points_per_day` 为每天每人分值，`points` 为总分，`cents` 为 0。排行中每项的 `days` 为该观众签到天数，`points` 是该观众的合计。排行仍需 `identity`，未授予 `names` 时显示匿名代号。普通历史规则和声明了 `daily_keyword` 的规则分别处理各自的汇总，避免把签到计分当成付费支持。查看[常客与贡献](starter/loyalty.json)中的两种演练。

回执事件的 `content` 是状态，`details` 含 `reference`、`rule`、`effect` 和 `status`。可以在选择器中按引用关联，不要假设不同请求按提交次序完成。

声明式规则可用 `"on":"receipt","receipt_for":"now"` 只处理本插件 `now` 动作规则的结果。省略 `receipt_for` 时接收所有本插件回执。标记、回放和待办请各自使用独立的状态键，避免刚勾完待办就把标记按钮显示为已完成。同一规则如果同时有多条请求，可以在选择器中按 `details.reference` 逐一记录。

| 状态 | 含义 |
| --- | --- |
| `queued`、`accepted` | 等待处理、接收插件已受理。均未保证最终动作完成 |
| `completed`、`submitted` | 已有完成确认、已送入语音队列。后者无法证明扬声器已经出声 |
| `cooldown`、`overflow`、`conflict`、`quiet`、`empty` | 冷却中、容量已满、其他插件优先、本场暂停新动作、内容为空 |
| `ignored`、`expired`、`failed`、`cancelled` | 主播忽略、确认过期、执行失败或操作被取消。必要时请核对宿主记录 |

从手动输入到接收，每次确认只消费一次请求。接收方未写入且未入队时原请求保留，主播可以在有效期内重试。已经写入清单但提醒被冷却时，只显示已保存与未提醒原因，请勿重复提交。私人任务和提醒无两分钟期限。其余候选在 120 秒后失效。队列总量 100，多来源共用时单个插件新增请求受 64 条限额约束。满队列转交可以原位替换。并发时不为新请求淘汰旧项目。

输入框上限为 256 个字符，标记表单的输入和加入模板前后缀后的标题都不能超过 160 个字符。超出时整次提交会被拒绝，原转交仍可选择私人待办。渲染后的私有任务或提醒最多 512 个字符，转交正文最多 256，其他动作最多 160，特定外部目标另有上限。超过上限时以最终确认页展示的内容为准。公开面板没有私有清单、输入框、状态按钮和设备详情。

设备、历史事件只可写私有数据或生成私人任务、提醒。回执只可修改本地数据，不能触发新动作。回执队列有界，程序退出或授权改变时可能不再投递。不要依赖它做交易、收费或不可撤销的自动化。具备存储能力的插件可在主播复盘中显示本场计数和跳过原因，原始事件不随这些计数写入。

## 文件监听与升级

```sh
node sdk/pack.mjs watch sender
node sdk/pack.mjs doctor next.dhplugin --previous old.dhplugin
node sdk/pack.mjs migration old.dhplugin next.dhplugin old-state.json
```

`watch` 只观察指定目录的 `manifest.json`、`replay.json` 和可选的 `selector.wasm`。每次变化重新组包、验参、在全新模拟房间演练，列出命中规则、缺失覆盖与动作类型。终端不输出私有数据、服务正文和事件内容。JSON 暂时写坏后可继续保存，下一次会自动再试。不会执行项目脚本、修改已安装插件或访问真实账号。使用 `--once` 可以在本机持续集成中运行一次。

`migration` 先核对来源、版本、权限变化与数据格式。演练首条必须为 `scope`，其中 `seed.version` 等于旧版数据版本。用 [rundown-state.json](starter/rundown-state.json) 查看模拟旧数据和断言的写法。结果显示保留、删除和新增的键名。发生迁移冲突时不会修改真实数据库。升级前仍需在应用中检查所有房间。

## 编写双插件测试

[flow.json](flow.json) 给出完整联动脚本。每一步的 `at` 在 0 到 86400 秒内递增或保持不变。使用 `event` 输入事件，可用 `to` 指定 `sender`、`receiver` 或对同一条主房间消息使用 `both`。用 `forward` 指定 `reference` 和接收规则 `rule`，用 `resolve` 指定待处理请求和模拟的 `result`。仅经过时间时填 `wait: true`。每个参与者最多处理 50 条输入，包括初始化、回执和转交。一个脚本最多 100 步。

`occupied` 可预留 0 至 100 个占用位置，`owner` 指定这些位置属于哪一边，默认为 `sender`。每边可设置 `settings`、`grants`、`seed` 和 `policy`。优先级 `priority` 为 0 至 9，同一消息中声明 `exclusive` 的插件优先，若有多个则按优先级和插件编号决定。`quiet` 只拦新动作。数据和计数仍按规则更新。使用 `expect` 核对 `matched`、`saved`、`outcomes`、`pending`、`queue`、`receipts`、`expired`、`retryAfter` 或 `data` 的指定字段。

每一步只选 `event`、`forward`、`resolve`、`wait` 中的一种操作。用 `{"pending":0,"queue":[]}` 检查队列是否已清空。对象只核对列出的字段，空对象要求对应的结果确实是空对象。例如 `{"matched":{}}` 可以检查没有命中记录的等待步骤，`{"pending":{}}` 不能用来检查数字。

单包 `replay` 观察规则意图。双插件演练额外覆盖待办、互斥、转交和失效。设备完成由测试脚本显式给出。真实设备、网络响应和系统调度仍需在对应宿主核验。

用 `resolve` 模拟播报入队时填 `submitted`，其他动作确认完成时填 `completed`。还可用 `ignored`、`failed` 或 `cancelled` 模拟忽略、失败或取消等待。尚未转交的请求只能忽略、取消或通过 `forward` 交给另一插件。同一连接中，停用接收插件或切换目标会把取消结果传给仍在运行的发起方。取消等待时，已发出的操作可能已经生效，请先核对执行记录再重试。

## 审核一份交付包

```sh
node sdk/pack.mjs audit receiver.dhplugin receiver/replay.json --report check.json
node sdk/pack.mjs audit receiver.dhplugin receiver/replay.json --verify check.json
```

`materials` 通过表示该包和脚本可读取，包声明符合当前工具版本，并已核对包内存在的签名。它不能代替投稿目录、账号或许可核验。`behavior` 为 `manual` 表示模块尚未执行，`no_assertions` 表示运行过但没有验收断言，`verified` 表示给定断言通过。继续检查 `missed` 中的未覆盖规则。报告绑定原文件、规范包、演练、工具代码和结果的摘要。修改其中任意一项后需要重新核对。复验会独立运行，并核对整份报告。报告本身不授予上架资格。

单包演练的 `checks` 统计实际核对了结果的事件数。同一事件里检查多个字段只计一次。比如 `"expect":{"applied":[]}` 会验证没有规则命中，而 `data: {}`、`metrics: {}`、`absent: []` 没有指定要核对的键。整份脚本如果只有这些空选择项，`audit` 会报告 `no_assertions`，`--verify` 会要求补充断言。

陌生模块不能只凭作者的报告运行。核实来源后在隔离环境添加 `--allow-wasm`，由审核人重新演练。保留报告时请放在投稿目录外。[审核与交接](PUBLISHING.md) 说明了身份、撤回和维护人变更的处理。
