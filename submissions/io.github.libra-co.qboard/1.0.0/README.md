# 答疑候场板

主持直播问答时，观众按口令排队，主播专心回答眼前一题。支持同一观众改题、主播补题、暂停收题和调整顺序。适用于弹幕姬 `>=0.5.1, <0.6.0`，采用 SDK v3。编号 `io.github.libra-co.qboard`，版本 `1.0.0`。

[安装包](qboard.dhplugin) · [模拟弹幕](replay.json) · [在线调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html) · [反馈问题](https://github.com/libra-co/danmakuhime-plugins/issues/new)

## 主播怎么用

1. 在兼容的弹幕姬标准版登录，打开「偏好设置 → 管理与更新 → 扩展与诊断」。从插件市场检查更新，搜索「答疑候场板」，或选择上面的本地安装包。先试用，核对作者、版本和权限后安装并启用。
2. 连接主房间，在互动扩展中查看候场板。要接收其他频道的消息，另行选择允许的来源。告诉观众发送 **提问 麦克风怎么选？** 也可以用中文或英文冒号分隔。修改口令后请同步告知观众。
3. 同一来源的同一匿名观众只有一个位置，重新发问会原位改题。前后留出至少一秒。口令之外的聊天、无法识别观众的消息和断线补回的旧问题都会忽略。不同频道的用户分别排队。
4. 看到当前题和下一题后，点「答完，下一题」计一次。点「移到队尾」留待稍后，点「跳过当前题」直接移除，两者都不计数。队列空时不会增加已答数。
5. 「暂停收题」后仍可用「主播补题」直接输入问题。要清空，先暂停，再点「清空」，之后可继续收题。满 8 题时仍可原位改题，新问题需等待空位。每题保留前 80 个 Unicode 码点，组合表情可能被截断。

## 权限与数据

| 权限 | 用途 |
| --- | --- |
| `chat` | 识别主房间的口令和问题 |
| `source_chat` | 接收主播另行授权的额外频道的提问 |
| `identity` | 用匿名编号识别原位改题和逐人冷却 |
| `controls` | 响应主播按钮和手动补题 |
| `lifecycle` | 根据连接和场次变化处理队列 |
| `storage` | 保存本场已答计数 |
| `widgets` | 在侧栏、场次摘要中提供计数组件 |
| `private_data` | 在本机保存最多 8 个问题、匿名编号、场次标记、暂停状态和操作提示，配额 8192 字节 |
| `panels` | 在主播面板展示问题、队列状态与操作，提供可选的公开计数 |

插件不读取昵称、不发弹幕、不接入外部服务。问题和匿名编号留在本地。若主播主动将面板交给 OBS，公开面板只展示本场已答数。请避免直接直播包含私有面板的桌面。

已答或跳过的问题从当前队列移除。收到开场、结束或断开事件时清空队列，结束或断开后暂停。重连时请检查收题状态，必要时点「继续收题」。遇到场次标记变化时不会沿用上一场的队列。强制退出可能错过结束事件，如需删除全部私有数据，请先停用，再用应用提供的清除功能。

## 先在本地演练

调试页选择本目录的 `qboard.dhplugin` 和 `replay.json`。核对来源后才允许执行 WebAssembly。整个演练使用虚构的消息，不用登录或连接真实房间。

- 第 5 步，首位变为「两人访谈用什么麦克风？」。另一个频道的「怎样降低风噪？」仍排第二。
- 第 8 步，暂停期间没有新题。第 9 步，主播可手动补题。
- 第 15 步，重复事件被忽略。正在收题，待答 2、已答 1，下一题为「如何接入调音台？」。公开面板只有已答计数，无外部动作。

使用 Node.js 20 或更高版本，从本目录执行下面的命令。单独下载本插件时，把 `SDK` 改成已解压的[开发工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)下的 `sdk` 目录。

```sh
SDK=../../../sdk
node "$SDK/pack.mjs" check qboard.dhplugin
node "$SDK/market.mjs" verify-author author.json
node --test selector.test.mjs
node "$SDK/pack.mjs" replay qboard.dhplugin replay.json --allow-wasm --trace | node check-replay.mjs
```

## 源码与构建

清单声明权限、界面、计数和规则。[选择器](selector.c) 在无导入的 WebAssembly 中处理队列，返回允许的规则和本地数据修改。只有通过宿主检查的规则才能生效。调试修改时请重新打包，直接演练清单会漏掉队列逻辑。

在本目录使用支持 wasm32 的 clang 和 wasm-ld。可通过 `WASM_CC`、`WASM_LD` 指定路径。本次使用 clang 22.1.8 和 LLD 21.1.8。不同版本的工具链可能生成不同字节。命令使用新文件名，不覆盖发行文件。

```sh
sh build.sh rebuilt.wasm
cmp selector.wasm rebuilt.wasm
node "$SDK/pack.mjs" pack manifest.json rebuilt.wasm local.dhplugin
node "$SDK/pack.mjs" replay local.dhplugin replay.json --allow-wasm --trace | node check-replay.mjs
```

可选的预算测试需要 Rust 与 Cargo，从本目录运行 `cargo run --locked --manifest-path metrics/Cargo.toml -- selector.wasm`。它用独立的 wasmi 解释器在 156 组合成输入上检查冷启动和重复调用，覆盖满队列、长口令、转义和多字节文本。结果只适用于该解释器版本和测试输入。测试构建产物与本地包请放在投稿目录以外。

- 签名包内容摘要（用 `pack.mjs check` 核对）为 `d6f1d6d1ea251c87b86587d1280a4aead930d4925a2b2778c4ddd8e83c38fe10`。
- 本目录安装文件的 SHA-256 为 `6b7c749434fc098f63f03c714a7e4197f320f817c7bd2c6de44077b29ebe77f8`。网站如果重新排版 JSON，文件字节会变化，内容摘要应一致。

## 分发

发布者为 DanmakuHime，GitHub 账号 `libra-co`。本目录提供的源码、构建材料、合成场景和安装包按 [MIT 许可](LICENSE) 授权公开分发。依赖库遵循各自许可。欢迎使用自己的插件编号、署名和密钥制作派生作品。反馈时请附应用版本与合成复现步骤，勿上传真实观众数据或密钥。
