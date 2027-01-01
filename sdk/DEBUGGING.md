# 用实际安装包调试

先用虚构的输入验证队列与面板，最后在兼容的弹幕姬中核对权限和真实连接。公开工具不需要安装主程序或登录直播平台。所有示例命令都从源码工具箱根目录运行，使用 Node.js 20 或更高版本。

## 生成兼容性报告

```sh
node sdk/pack.mjs doctor sdk/starter/ideas.json --host 0.5.3
node sdk/pack.mjs doctor next.dhplugin --host 0.5.3 --previous previous.dhplugin
```

命令输出 JSON，失败返回非零。`OK` 表示静态检查通过。`FILE` 表示输入不可读，`MANIFEST` 表示声明不合法，`SIGNATURE` 表示署名核验失败，`HOST` 表示客户端版本不匹配，`UPGRADE` 表示发布者、编号、版本顺序或数据格式不符合升级条件，`DEMO` 表示演练没有通过。报告中的字段变更基于声明，桌面客户端仍需实际检查已有房间的数据。报告不能代替发布者身份核验、市场审核或设备验收。

`host` 是本次检查的目标版本。报告中的 `publicClient` 单独列出上次核对的正式版、核对日期与版本兼容性。即使 `ok` 为 `true`，`publicClient.compatible` 仍可能为 `false`，表示该正式版无法安装。没有版本记录时请自行核对。指定 `--host` 不会改变这份公开记录。

`demo.status` 的 `external` 表示需另给演练文件，`verified` 表示自带声明式演练已运行通过，`failed` 表示演练失败，需按 `message` 提示核对输入与断言，`manual` 表示有 WebAssembly 模块，需信任来源后显式运行。若 `demo.checks` 为 0，演练还没有核对任何预期结果。提交前请补充[可复验的断言](STUDIO.md#审核一份交付包)。

使用 `node sdk/pack.mjs replay plugin.dhplugin --demo --trace` 回放。独立 Mac 版支持 `./dhplugin --capabilities` 与 `./dhplugin --demo plugin.dhplugin`。仅在确认来源后给含模块的包加 `--allow-wasm`。

注意 Mac 工具箱 0.5.4 的 `./dhplugin --simulate 插件.dhplugin 事件.json` 会直接执行包内模块，不接受额外的 `--allow-wasm` 参数。仅在审核并信任插件后运行此命令。检查陌生文件时请用 `--check` 或 Node 的 `doctor`。

### 清单旁边有 selector.wasm 时

项目中的 SDK v1 源清单请命名为 `manifest.json`。`doctor` 和 `check` 会一起静态检查同目录的 `selector.wasm`，不会执行模块。即使暂时没有独立的 `replay.json`，也可以检查源码。报告应显示 `guest: true`。随包演练状态应为 `manual`，没有随包演练时为 `external`。源码摘要可与同内容的未签名包对照。签名后摘要还包含署名，送审时请核对最终包。

以 `my-plugin` 为项目目录，先检查再生成新包。下面最后两条命令会运行模块，只用于已审阅并信任的代码。

```sh
node sdk/pack.mjs doctor my-plugin/manifest.json
node sdk/pack.mjs pack my-plugin/manifest.json my-plugin/selector.wasm local.dhplugin
node sdk/pack.mjs watch my-plugin --once --allow-wasm
node sdk/pack.mjs replay local.dhplugin my-plugin/replay.json --allow-wasm --trace
```

- 如果把这类源清单直接传给 `build`、`sign`、`replay`、`flow` 或 `migration`，工具会中止并提示先用 `pack`。遗漏选择器可能让互斥规则同时触发。纯声明项目请移走无关模块。
- `selector.wasm` 须为非空普通文件，最大 512 KiB。遇到空文件、符号链接或大小错误，请重新编译到项目目录再试。
- 已打包的 `.dhplugin` 始终只按包内字节检查和回放。使用其他文件名的独立 JSON 时，工具不会把旁边的模块算进去。自选模块路径时请直接 `pack`，再检查安装包。

运行中的插件可在「已安装 → 管理 → 运行诊断」检查最近 32 条痕迹和 16 项执行结果。可看到未匹配、条件限制、冷却、重复、历史补记、过期与待办。没有消息时，先核对是否已连接及附加来源是否获准。诊断不复制观众或消息正文，停用及切换房间会重置当前诊断。

## 直接用浏览器

打开[安装包调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html)。从市场选一个插件，或选择本机的 `.dhplugin` 和 `replay.json`。文件在当前浏览器内处理。市场示例会从本站读取签名目录和公开演练数据。

1. 先看插件编号、作者公钥、权限和规范化包摘要。单文件签名只能验证内容与该密钥匹配，作者身份需另行核对。
2. 有 WebAssembly 时先检查来源，确认信任后再勾选并运行。网页不会自动执行模块。
3. 在「事件记录」选择一行，查看运行到这里的面板和数据。每次都从空状态重新演练。回到最后一条才能继续追加操作。
4. 在主播面板试按钮、输入框或普通弹幕。切到「OBS 公开面板」检查可公开区块。宿主还需主播主动选择展示内容。网页不会连到 OBS。
5. 用「保存 JSON」保存可复现的模拟事件。请勿分享真实观众数据或包含私有值的原始结果。

## 把同一场演练带到 Mac

弹幕姬 0.5.2 的「插件实验室」可从欢迎页、登录页、独立试用版顶部或插件中心进入。无须直播账号、安装或真实权限。一次回放只使用内存中全新的演练数据。输入 1 至 50 条事件，上限 512 KiB。

调试自己写的插件时，请准备两个文件。先在[在线演练](https://libra-co.github.io/danmakuhime-plugins/#play)点「生成测试包」，或用 SDK 的 `build` 或 `pack` 生成 `.dhplugin`。再从「模拟事件 → 导出到弹幕姬」保存演练项目 `replay.json`。演练项目只包含模拟输入和参数，Mac 需要先打开对应的插件包。`manifest.json` 留在开发项目里，详见[Mac 工具箱示例](starter/README.md#使用可选的-mac-工具箱)。

1. 在[安装包调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html#io.github.libra-co.qboard)打开答疑候场板，核对作者、版本和摘要。「导出到弹幕姬」默认选择完整项目。可保存 `replay.json`，或直接复制。
2. 在 Mac 选择「答疑候场板」，也可打开已核验的本机安装包。确认信任后才勾选允许运行模块。用「读取 JSON」导入，或将内容粘贴到「查看或编辑事件」。市场示例已带同一批 15 条事件，可直接运行。
3. 核对待答 2 题、本场已答 1 题。点「答完，下一题」，应只剩调音台问题，已答变为 2。切换到「OBS 公开面板」只应看到本场已答。全程只处理模拟输入。
4. 编辑参数时保留事件与展开状态，旧结果作废。完整项目中的 `settings` 或 `setting` 默认覆盖同名参数。可关闭「本次使用文件里的参数」再运行。项目里的 `grants` 只影响模拟。要比较两次运行，请先复制项目并保留原文件。
5. 已安装插件可进入「本机演练 → 开发者 · 重放事件」。改参数后可选择「重放到上次位置」。错误会指出对应事件，运行中途遇到条件不符或检查失败时可选择「运行到出错前」。失败不会改动插件的真实数据。

### 使用 0.5.1

旧版编辑器只接收事件数组。网页导出时选「仅事件数组」，或运行下面的命令。同名设置需手动核对，建议先修改设置再粘贴。旧客户端不支持新的换场、授权、重启、列表操作和状态检查。

```sh
node sdk/pack.mjs desktop-events market/replays/io.github.libra-co.qboard.json desktop-events.json
```

## 检查状态与迁移

使用 [直播流程单](starter/rundown.json) 和 [换场样本](starter/rundown-state.json) 模拟跨房间、换场、断线、撤权、恢复、重启和旧版迁移。最后一条会将新补充的安排置顶。再用[迁移失败样本](starter/rundown-migration-failure.json)确认目标键冲突会在第 1 条报告失败。后一条命令应以非零状态退出。

```sh
node sdk/pack.mjs replay sdk/starter/rundown.json sdk/starter/rundown-state.json --trace
node sdk/pack.mjs replay sdk/starter/rundown.json sdk/starter/rundown-migration-failure.json
```

| 事件 | 行为 |
| --- | --- |
| `scope` | 用虚构的 `account`、`room`、`session` 切换范围。相同账号和房间共享私有数据，按场次计算的指标分别统计。首次进入该范围时可给 `seed` 提供 `version` 和 `values`。之后禁止重复灌入旧数据 |
| `disconnect`、`connect` | 断开和恢复模拟连接。断线期间普通事件跳过，不会在重连后补做。相同房间与来源的重复 `event_id` 不会再次触发状态变化 |
| `access` | `grants` 是清单权限子集，`sources` 是模拟连接代号数组，例如 `["twitch/a"]`。传空数组可撤销。启用来源限制后，切换范围、断开、重启或重新授权时，需重新指定连接 |
| `restart` | 重建执行实例，清除未完成计时、临时授权和撤销记录，保留房间私有数据与统计 |
| `list` | 使用 `panel`、从 0 开始的 `block`、`op` 和从 0 开始的 `row`。`undo` 不需要行号。宿主只接受对应区块已声明的操作 |

规则插件的每条模拟事件都可附带 `expect`。检查紧跟这条事件执行，失败时立即停止并指出字段，检查项不会发给插件。`data` 检查指定键的完整值，`absent` 检查键确实不存在，`metrics` 检查当前指标值。还可检查 `enabled`、`connected`、`reason` 和顺序完全相同的 `applied`。例如以下内容可直接用于流程单。

```json
{"events":[
  {"kind":"button","content":"add","input":"开场","expect":{"data":{"items":["开场"]}}},
  {"kind":"scope","account":"另一位","room":"B","session":"1","expect":{"absent":["items"]}},
  {"kind":"scope","account":"demo","room":"demo","session":"2","expect":{"data":{"items":["开场"]}}}
]}
```

`--trace` 提供每步的命中情况与各场次的统计。`scope`、`access`、`restart` 和 `list` 只控制模拟器，永远不会送进 WebAssembly。重放结束后不会留下可读取的安装记录、房间数据或授权。手动保存的演练文件可能含私有值，请使用虚构输入。

## 从最小例子开始

```sh
node sdk/pack.mjs init blank dev.example.counter "Demo" counter
node sdk/pack.mjs build counter/manifest.json counter/dev.dhplugin
node sdk/pack.mjs replay counter/dev.dhplugin counter/replay.json --trace
```

这会产生一个手动计数按钮。预期 `cards[0].value` 为 1，第一步的 `applied` 包含 `add`。若项目使用选择器，必须用 `pack` 指明模块。单独回放源清单无法证明模块参与了处理。

## 回放签名包和模块

```sh
node sdk/pack.mjs check market/packages/questions.dhplugin
node sdk/pack.mjs replay market/packages/questions.dhplugin sdk/examples/replay.json --allow-wasm --trace
```

旧版提问提醒示例会产生一条私有提醒。开发自己的模块时，把下面的文件名换成你的路径。打包需要一个尚未存在的目标文件。

```sh
node sdk/pack.mjs pack manifest.json selector.wasm build.dhplugin
node sdk/pack.mjs replay build.dhplugin replay.json --allow-wasm --trace
```

Node 的 `check`、`pack`、`build` 和投稿检查不会实例化模块。`replay` 对已签名包先验签。Node 演练需显式传入 `--allow-wasm`，网页需勾选信任。`replay` 使用这个选项还会检查文件中确实有模块。不要对不可信文件启用它。

模块在独立 Worker 中运行，不提供任何导入。每轮回放限 3 秒，超时即终止。WebAssembly 的初始内存和最大内存都应不超过 64 页，表不超过 2048 项。为了在 JavaScript 环境限制资源，带模块的演练要求在模块中显式声明这些上限。若工具链只生成未设最大值的内存，可在链接时指定 `--max-memory=4194304`。这项演练限制不改变主程序的接口。

## 读懂结果

| 字段 | 用途 |
| --- | --- |
| `cards` | 核对累计值、排行、面板和公开投影。检查 `overlay` 时不要把同一张卡的私有 `panel` 发给观众 |
| `effects` | 模拟动作意图。真实设备、服务、发言和上屏仍由主播及宿主决定 |
| `data` | 私有存储本轮结果。调试时可直接断言某个键的值 |
| `trace[].selected` | 选择器提出的规则。没有这个字段表示这一步没有调用选择器 |
| `trace[].applied` | 通过本轮条件并执行到动作或写入阶段的规则编号 |
| `trace[].skipped` | 跳过的规则和原因。常见原因是重复事件 `duplicate`、缺授权 `permission`、未订阅 `subscription`、选择器未选中 `selector`、条件不符 `condition`、逐人冷却 `member_cooldown` 和补回 `recovered` |

提交场景最多 50 条事件。按时间顺序填写 `after` 秒数。同一来源的 `event_id` 代表同一条记录。主房间和额外频道使用独立身份范围。可以提供 `grants` 列出希望模拟的权限子集，缺少规则必需项时 规则插件在演练中暂停，恢复授权后才能继续执行。旧格式 1 可使用 `setting` 传入单个设置字符串。规则插件使用 `settings` 对象，字段定义见[类型声明](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/types.ts)。

## 可选的 WebAssembly 预算检查

浏览器里运行很快的模块，在桌面解释器里仍可能超出预算。对可信包运行下面的命令。它会先验签（若已签名），按 SDK 权限和去重规则回放，再用公开的 wasmi 2.0.6 对实际传给模块的每一帧进行第二次检查。该步骤只需要公开工具箱与编译器。

```sh
node sdk/pack.mjs budget market/packages/qboard.dhplugin market/replays/io.github.libra-co.qboard.json --allow-wasm
```

- 这条可选命令需要 Rust 和 Cargo。使用近期稳定版，解释器要求 Rust 1.86 或以上。首次构建由 Cargo 下载锁定的依赖，复用缓存时可设置 `CARGO_NET_OFFLINE=true`。常规打包、验签和演练仍只需 Node.js。
- 初始化和单次事件分别按 250,000 单位计算。报告的「新实例」列显示每个事件单独放进新实例的开销，「连续执行」列按本次演练顺序共用实例。两者均使用同一份 SDK 模拟输入，包含插件已获准使用的数据快照。连续执行输出与原演练不同会报错，新实例结果不同时会标记。
- 案例中 15 条事件只有 14 次模块调用。最后一条已去重，报告保留原始序号。若报告为零次调用，请检查事件类型、订阅和授权。把最重的情况放进演练，比如队列已满时改题、重复转义字符和接近长度上限的弹幕。
- 输出只列序号、类型和消耗等诊断信息，不打印输入正文、模块回复或私有状态。追加 `--json` 便于自动检查，超出预算时命令以非零状态退出。作者可先用 `replay --trace` 回看该序号。
- 数值会随解释器版本、实际字段长度和执行方式变化。工具使用模拟身份、场次与授权，没有复现全部宿主限制，也无法保证所有真实输入都能运行。独立 Worker 的超时和模块静态检查仍然生效。

## 桌面端还要检查什么

- WebAssembly 的执行时间不能换算成桌面解释器的指令预算。正式提交前应在兼容宿主试运行，特别检查长弹幕、转义字符、满容量和首次调用。
- 演练可变更模拟账号、房间和场次，状态只保留在本次重放中。匿名排行使用演练专用的显示序号。补回事件可改变统计，但不会发送实时动作。真实连接中断、跨重启的磁盘存储、旧安装升级、设备授权、网络和真实上屏仍需另测。服务回执由演练数据显式提供，工具不发送实际请求。
- 弹幕姬 0.5.1 的插件中心需要登录。打开「偏好设置」，展开末尾的「管理与更新」，选择「扩展与诊断」。已打开时末尾会显示当前页名称。使用「安装本地插件」选择单文件包，或在「发现插件」检查更新后从市场安装。应用内启用后仍需连接合适的来源。其他频道按连接单独授权，只有在需要上屏时才打开公开展示。
- 调试页可在本机运行。解压工具箱后在根目录执行 `python3 -m http.server 8080 --bind 127.0.0.1`，然后访问 `http://127.0.0.1:8080/debug.html`。不要直接通过文件协议打开。
## 边修改边调试

使用 [文件监听、双插件联动和行为复验](STUDIO.md) 可以检查单个包以外的行为。演练中命中规则、保存数据、进入待办与收到最终回执是独立的检查项。
