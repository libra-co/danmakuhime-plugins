# 弹幕姬插件平台

面向主播和开发者的独立插件市场。这里提供 MIT 许可的 SDK、文档、可运行示例和已签名的市场目录。本项目不包含桌面应用、桌面端原生工具或应用源码。

[浏览插件](https://libra-co.github.io/danmakuhime-plugins/#market) · [在线演练](https://libra-co.github.io/danmakuhime-plugins/#play) · [开发文档](https://libra-co.github.io/danmakuhime-plugins/#guide) · [作者中心](https://libra-co.github.io/danmakuhime-plugins/authors.html) · [下载纯源码工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)

## 我是主播

当前开发工具的验收版本为 0.5.4，尚未正式发布。核对时的公开正式版 0.4.1 不支持目录中的插件。可以先在线演练，也可以在市场填写已安装的弹幕姬版本查询兼容性。

在网站按用途选择插件，展开查看权限、适用版本和作者，下载单个 `.dhplugin`。在兼容版本的弹幕姬中进入「偏好设置 → 管理与更新 → 扩展与诊断」，先试用，再安装和授权。支持直接在应用内浏览签名市场的版本可从「发现插件」安装。v3 示例需要 0.5.1 或兼容更新版，桌面应用的实际可用版本以作者提供的渠道为准。

[试试灵感收集板与转交台](sdk/WORKFLOWS.md)，可离线验证右键、面板、进度环和随包演练的声明方式。

## 试试答疑候场板

主持答疑时，观众发送「提问 麦克风怎么选？」即可排队。重新发问保留原位置。主播可以暂停收题、手动补题、顺延和跳过。问题留在本机，主动公开的面板只显示本场已答数量。

[下载 1.0.0](https://libra-co.github.io/danmakuhime-plugins/market/packages/qboard.dhplugin) · [回放 15 条模拟消息与操作](https://libra-co.github.io/danmakuhime-plugins/debug.html#io.github.libra-co.qboard) · [阅读源码和使用说明](https://github.com/libra-co/danmakuhime-plugins/tree/main/submissions/io.github.libra-co.qboard/1.0.0)

从弹幕姬 0.5.2 的「插件实验室」选答疑候场板，核对签名和模块后运行 15 条示例。预期待答 2、已答 1。点「答完，下一题」后应只剩调音台问题。网页「导出到弹幕姬」支持完整项目，0.5.1 的已安装插件请选事件数组。[完整验收步骤](sdk/DEBUGGING.md#把同一场演练带到-mac)

## 我想做插件

[工作台开发指南](sdk/STUDIO.md)有六个新模板，覆盖从房管提交到剪辑处理的完整示例。用本地 Node 工具或调试页试一遍，不需要登录。桌面新增能力的本机验收目标为 0.5.4。

[直播流程单](sdk/starter/rundown.json)演示私有动态列表、置顶和撤销。[演练项目](sdk/starter/rundown-state.json)演示多房间切换、断线与升级验证。使用这些增补能力需要 0.5.2 或兼容的更新版本。通过 `node sdk/author.mjs --help` 查看投稿、修订和上架查询命令。

只想检查成品时，打开[安装包调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html)。用自己的模拟事件逐步回放，切换主播和 OBS 面板，不用登录直播账号。要从最少字段开始，可把下面的 `signals` 换成 `blank`。

可先在浏览器演练，也可以从本目录运行 Node.js 20 及以上版本，无需安装依赖。

```sh
node sdk/pack.mjs init signals dev.example.feedback "我的署名" feedback
node sdk/pack.mjs replay feedback/manifest.json feedback/replay.json
node sdk/pack.mjs build feedback/manifest.json feedback/local.dhplugin
node sdk/pack.mjs check feedback/local.dhplugin
node sdk/pack.mjs replay feedback/local.dhplugin feedback/replay.json --trace
```

- [第一个插件](sdk/starter/README.md) 和 [v3 开发指南](sdk/v3.md) 讲解从规则到直播面板、私有数据和服务请求的完整流程。
- [调试成品包](sdk/DEBUGGING.md) 包含 v1 / v2 / v3 签名包、WebAssembly 运行条件、权限和逐事件诊断。
- 使用 WebAssembly 时，可选用 [预算检查](sdk/DEBUGGING.md#可选的-webassembly-预算检查) 定位耗时的事件。该命令另外使用 Rust 与 Cargo。
- [兼容性](sdk/COMPATIBILITY.md)、[v2 规则](sdk/v2.md)、[v1 模块](sdk/README.md)、[类型定义](sdk/index.d.ts) 与 [JSON Schema](sdk/manifest.schema.json) 提供接口参考。
- [署名与上架](sdk/PUBLISHING.md) 和 [贡献指南](CONTRIBUTING.md) 说明账号核验、签名、审查、评价与撤回机制。无需进入市场也可以自行发布。

## 校验

```sh
node sdk/market.mjs verify market/catalog.json
node --test sdk/test.mjs
```

已下载工具箱时，保留原始 ZIP，解压后从目录内执行 `python3 scripts/bundle.py --check`。如果 ZIP 改过名字或保存在别处，追加实际的 ZIP 路径。此命令比较源码与压缩包内容，签名目录另由上面的校验命令核对。

测试使用合成事件和临时作者密钥，覆盖作者验证、签名包、权限、迁移、演练、版本和社区评价。无需连接真实直播间。

[目录公钥与校验实现](sdk/catalog.mjs) · [MIT 许可](LICENSE)

收录插件的版权和许可由各自作者声明。提交到市场仅代表授予必要的分发权限。
