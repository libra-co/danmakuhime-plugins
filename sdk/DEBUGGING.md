# 用实际安装包调试

先用虚构的输入验证队列与面板，最后在兼容的弹幕姬中核对权限和真实连接。公开工具不需要安装主程序或登录直播平台。所有示例命令都从源码工具箱根目录运行，使用 Node.js 20 或更高版本。

## 直接用浏览器

打开[安装包调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html)。从市场选一个插件，或选择本机的 `.dhplugin` 和 `replay.json`。文件在当前浏览器内处理。市场示例会从本站读取签名目录和公开演练数据。

1. 先看插件编号、作者公钥、权限和规范化包摘要。单文件签名只能验证内容与该密钥匹配，作者身份需另行核对。
2. 有 WebAssembly 时先检查来源，确认信任后再勾选并运行。网页不会自动执行模块。
3. 在「事件记录」选择一行，查看运行到这里的面板和数据。每次都从空状态重新演练。回到最后一条才能继续追加操作。
4. 在主播面板试按钮、输入框或普通弹幕。切到「OBS 公开面板」检查可公开区块。宿主还需主播主动选择展示内容。网页不会连到 OBS。
5. 用「保存 JSON」保存可复现的模拟事件。请勿分享真实观众数据或包含私有值的原始结果。

## 把同一场演练带到 Mac

弹幕姬 0.5.1 的「开发者 · 重放事件」接受 **1 至 50 条事件组成的 JSON 数组**。直接粘贴包含 `events` 的项目对象时，即使只有几条，也可能提示「请选择最多 50 条模拟事件」。

1. 打开[答疑候场板的完整案例](https://libra-co.github.io/danmakuhime-plugins/debug.html#io.github.libra-co.qboard)，核对签名，信任后运行。第 5 步改题不会改变顺序。第 15 步待答 2、已答 1，公开面板只有已答计数。
2. 在调试页点「导出到弹幕姬」。在线演练台也可切到「模拟事件」再导出。核对后复制全部事件或保存为 `desktop-events.json`。导出包含编辑器里的全部事件，即使时间线目前停在中间。
3. 打开兼容的标准版，登录后进入「偏好设置 → 管理与更新 → 扩展与诊断」。可在「发现插件」检查更新，或用「安装本地插件」。如果文件选择器的「打开」呈灰色，先进入包所在文件夹，再单击实际的 `.dhplugin` 文件。不要选择源码 ZIP。
4. 安装前可在「模拟观众弹幕」输入 `提问 麦克风怎么选？` 并点「本机试用」。留空时的通用样本可能没有匹配口令。安装后即使保持停用，也可在「已安装」里找到插件，展开「本机演练 → 开发者 · 重放事件」，粘贴数组并点「运行模拟」。无需接入真实直播间。
5. 桌面演练只接收事件，`settings`、`setting` 和 `grants` 不随数组传递。先修改参数再粘贴事件，修改参数可能重置演练区。不要为对比模拟结果而授予真实权限。保留完整项目文件，方便继续调整。需要移除测试插件时，展开「版本与文件」并选择「卸载」。

命令行也能从同一份文件导出。省略目标路径时只向标准输出写入 JSON 数组，提示写入标准错误。已有目标文件不会被覆盖。下面的命令从工具箱根目录执行。

```sh
node sdk/pack.mjs desktop-events market/replays/io.github.libra-co.qboard.json desktop-events.json
node sdk/pack.mjs replay market/packages/qboard.dhplugin desktop-events.json --allow-wasm --trace
```

导出的数组也能重新读入调试页、在线演练台或命令行。更换同一编号的本机包时，调试页保留当前模拟事件，清除旧结果并重新要求确认模块。刷新页面前请保存手工编辑的内容。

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

`check`、`pack`、`build` 和投稿检查不会实例化模块。`replay` 对已签名包先验签。只有显式传入 `--allow-wasm` 或在网页勾选信任时才运行模块。这个选项还会检查文件中确实有模块。不要对不可信文件启用它。

模块在独立 Worker 中运行，不提供任何导入。每轮回放限 3 秒，超时即终止。WebAssembly 的初始内存和最大内存都应不超过 64 页，表不超过 2048 项。为了在 JavaScript 环境限制资源，带模块的演练要求在模块中显式声明这些上限。若工具链只生成未设最大值的内存，可在链接时指定 `--max-memory=4194304`。这项演练限制不改变主程序的接口。

## 读懂结果

| 字段 | 用途 |
| --- | --- |
| `cards` | 核对累计值、排行、面板和公开投影。检查 `overlay` 时不要把同一张卡的私有 `panel` 发给观众 |
| `effects` | 模拟动作意图。真实设备、服务、发言和上屏仍由主播及宿主决定 |
| `data` | v3 私有存储本轮结果。调试时可直接断言某个键的值 |
| `trace[].selected` | 选择器提出的规则。没有这个字段表示这一步没有调用选择器 |
| `trace[].applied` | 通过本轮条件并执行到动作或写入阶段的规则编号 |
| `trace[].skipped` | 跳过的规则和原因。常见原因是重复事件 `duplicate`、缺授权 `permission`、未订阅 `subscription`、选择器未选中 `selector`、条件不符 `condition`、逐人冷却 `member_cooldown` 和补回 `recovered` |

提交场景最多 50 条事件。按时间顺序填写 `after` 秒数。同一来源的 `event_id` 代表同一条记录。主房间和额外频道使用独立身份范围。可以提供 `grants` 列出希望模拟的权限子集，必须保留规则必需项。v1 可使用 `setting` 传入单个设置字符串。v2 和 v3 使用 `settings` 对象，字段定义见[类型声明](index.d.ts)。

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
- 使用模拟账号代号与时间。同一轮固定房间和场次。真实断线、跨场持久化、迁移、动作冷却、设备授权、网络和真实上屏需要另测。服务回执由演练数据显式提供，工具不发送实际请求。
- 弹幕姬 0.5.1 的插件中心需要登录。打开「偏好设置」，展开末尾的「管理与更新」，选择「扩展与诊断」。已打开时末尾会显示当前页名称。使用「安装本地插件」选择单文件包，或在「发现插件」检查更新后从市场安装。应用内启用后仍需连接合适的来源。其他频道按连接单独授权，只有在需要上屏时才打开公开展示。
- 调试页可在本机运行。解压工具箱后在根目录执行 `python3 -m http.server 8080 --bind 127.0.0.1`，然后访问 `http://127.0.0.1:8080/debug.html`。不要直接通过文件协议打开。
