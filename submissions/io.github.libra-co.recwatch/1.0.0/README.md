# 漏录提醒

**给一边直播一边录素材的主播。** OBS 已经开始推流，却忘了点录制，或中途暂停后没恢复，这个插件会给你一条私人提醒。只要同一次异常还没结束，换场景也不会重复提醒。

支持弹幕姬桌面版 `>=0.5.4, <0.6.0`，SDK v1.0.0。提交时 0.5.4 仍是本机验收版。公开正式版 0.4.1 无法安装。可以先在[在线调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html)用模拟事件试用。

## 直播前

1. 从插件中心选择本地安装，打开 `plugin.dhplugin`。核对作者、版本、权限和模块来源，确认后启用。请勿单独打包或安装 `manifest.json`，判断逻辑需要随包的 WebAssembly 模块。
2. 连接主房间，在「漏录提醒」的本场设置里允许读取设备状态，确认 OBS WebSocket 已连接。每次重新连接房间或重新启用后检查本场授权。
3. 把面板放在手边，需要安静时关闭「异常或失联时发私人提醒」。只关提醒仍会更新面板。可以给「标记当前时刻」分配快捷键。

## 看懂结果

| 上一次收到的状态 | 建议 |
| --- | --- |
| 推流未录制 | 到 OBS 核对是否应该开启录制 |
| 录制已暂停 | 需要继续留档时在 OBS 恢复录制 |
| 无法确认 | 检查本场授权和 OBS 连接。断线不会算作漏录 |
| 正在录制 | 最近一次检测时录制正常 |
| 未推流 | 不检查单独录制造成的变化 |

面板显示本场检测到的异常次数及最近三段记录。时间采用北京时间。显示的是最近一次状态变化的快照。宿主约每五秒检查一次，短暂变化可能被漏掉。停用本场读取后，屏幕上可能保留旧值。

从正常状态变为未录制或暂停算一段。首次收到的状态已异常时，从发现时算起。两种异常直接互换仍算同一段，记录首次原因。观察到恢复时给出估计时长。失联后到下一次明确恢复或停流之前归在同一段，期间时长未知。停流不会被当成恢复。刚收到失联通知时，请在 OBS 核对真实情况。旧的待办提醒需手动处理。

「标记当前时刻」只申请在**点击时刻**打点。登录并连接主房间后由你逐条确认。前 60 秒、后 15 秒是复盘的建议范围。按钮跟踪最近受理的请求。新请求被拒绝时，已有待确认标记仍可继续收到结果。回执可能因断开或退出而缺失，这时请以时间线为准。它不会自动控制 OBS、保存回放或找回未录到的画面。取消等待时请核对实际时间线。

## 权限和数据

| 权限 | 用途 |
| --- | --- |
| `devices` | 本场另行授权后读取 OBS 快照。仅使用连接、推流、录制、暂停四个状态 |
| `notes` | 异常开始或推流中失去状态时提示主播 |
| `panels` | 在本机显示检查状态、最近三段异常和标记操作 |
| `private_data` | 按账号、房间保存本场的匿名场次代号、观察时间、状态、次数、三段记录、是否等待新标记、最近标记引用和回执。每个范围最多 4 KiB |
| `controls` | 由主播点击按钮或使用自己绑定的快捷键 |
| `timeline` | 人工确认后在本机时间线增加排查标记 |
| `receipts` | 显示本插件标记请求的排队、完成、忽略、取消等结果 |

没有公开面板内容。插件不发弹幕、不访问外部服务、不读直播账号凭据、观众资料、音视频或录制文件，不保存场景名。主动分享屏幕时仍请注意保护自己的窗口。新场次收到首个设备快照后重置本场统计。移除插件前可先检查需要保留的标记。

## 核对文件

签名版包文件和规范化内容的摘要用途不同。可在 Mac 终端进入插件文件所在的目录，运行以下命令核对下载文件。

```sh
shasum -a 256 plugin.dhplugin
```

| 核对位置 | 预期 SHA-256 |
| --- | --- |
| 原始文件 | `dd9e01342a0d2217494b2521f5aa598cbb11325d38154850f413541dd59e3284` |
| 调试器「权限与文件指纹」或 SDK 的 `digest` | `0578e0bbc714a2672abe65943166451b2d2c5bc153789c6407a2fe7e3bc4db33` |

签名对应的发布者公钥为 `fc1f8c4f74d78c26f886f2f3c19bb3a062042b88059bffe14a427e538a892b23`。可在[作者中心](https://libra-co.github.io/danmakuhime-plugins/authors.html)核对登记账号。审核进度见[投稿 #12](https://github.com/libra-co/danmakuhime-plugins/pull/12)，以签名目录的收录状态为准。

## 复验和开发

把本次投稿的版本目录放入可写的工作目录，在[独立工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)根目录执行。需要 Node.js 20 或以上。将 `D` 改为版本目录的实际路径。请先审核源码并确认信任，再显式运行本插件的模块和测试。

```sh
D="submissions/io.github.libra-co.recwatch/1.0.0"
node sdk/pack.mjs doctor "$D/plugin.dhplugin" --host 0.5.4
node sdk/pack.mjs replay "$D/plugin.dhplugin" --demo --trace --allow-wasm
node sdk/pack.mjs audit "$D/plugin.dhplugin" "$D/replay.json" --allow-wasm
```

14 条虚构事件包含 14 个预期检查。应有 3 段异常、4 条私人提醒（含 1 条失联提醒）、1 次手动标记请求。第一次约 28 秒后观察到恢复，第二次经过失联后恢复，第三次直到停流也未确认恢复。最终面板为「未推流 · 不检查漏录」，标记回执为已完成，OBS 无公开内容。标记和回执均为模拟。审核报告应为 `verified` 且 `missed` 为空。未允许执行模块时行为状态为 `manual`。

## 从 TypeScript 构建

`plugin.ts` 定义状态、面板、提醒、标记和回执规则，`replay.json` 同时用于内嵌演练与独立检查。客户端只读取生成的清单和选择器，不会执行 TypeScript。设备异常的判断和去重由 `selector.c` 完成。

开发测试使用 Node.js 24+，从工具箱内的独立 SDK 安装，不访问 npm 注册表。以下操作请在可写副本完成。用上节的 `D` 指向该副本，从工具箱根目录运行。

```sh
npm install --prefix "$D" --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false "$PWD/danmakuhime-sdk-v1.tgz"
node --test "$D/selector.test.ts"
```

16 项测试覆盖 625 种连续四次的设备快照，以及相邻场次、权限撤销和标记回执乱序。默认读取并验签同目录的成品包。第一项检查会把生成的清单、选择器和模拟数据与交付内容逐项比对。

选择器为独立 C11 模块，无外部导入。重建需要可输出 wasm32 的 Clang 和 wasm-ld，初始与最大内存均为 192 KiB。可用 `CC` 与 `WASM_LD` 指定工具。修改代码后，用下面的命令重建并测试本地版。

```sh
node "$D/plugin.ts" > "$D/next.json" && mv "$D/next.json" "$D/manifest.json"
sh "$D/build.sh"
DH_TEST_SOURCE=1 node --test "$D/selector.test.ts"
node sdk/pack.mjs pack "$D/manifest.json" "$D/selector.wasm" local-recwatch.dhplugin
node sdk/pack.mjs watch "$D" --once --allow-wasm
node sdk/pack.mjs budget local-recwatch.dhplugin "$D/replay.json" --allow-wasm
```

预算检查另需 Rust 和 Cargo。自行发布衍生插件时，请改用自己的插件编号、署名与密钥。若已安装 TypeScript 和 Node 类型，也可运行以下静态检查。

```sh
tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler --types node --allowImportingTsExtensions "$D/plugin.ts" "$D/selector.test.ts"
```

## 支持

版本 1.0.0，采用 MIT 许可。在[插件平台 Issues](https://github.com/libra-co/danmakuhime-plugins/issues)反馈时请附插件编号、版本和可复现的虚构步骤。请勿粘贴真实账号、密钥、观众信息或直播日志。
