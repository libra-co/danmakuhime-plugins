# 参与弹幕姬插件平台

## 反馈使用体验

请在 [Issues](https://github.com/libra-co/danmakuhime-plugins/issues) 说明应用版本、插件编号、预期行为、实际行为和不含真实数据的重现步骤。评价可以在市场选择星级，再亲自在 GitHub 确认发布。请勿提交密钥、直播账号、个人信息或观众聊天记录。

## 改进工具箱

SDK 与文档可以独立提交 PR。附上复现输入、期望结果和测试，运行 `node --test sdk/test.mjs`、`node --test scripts/review-submission.test.mjs` 和 `python3 scripts/bundle.py`。维护者审核后将相同的公开文件和测试同步至客户端的兼容性检查，再重新导出比对共享文件。此流程不需要提交桌面应用或其历史。仅在核实正式客户端下载渠道后更新 `sdk/capabilities.json` 中的公开版本。

## 上架插件

先阅读[署名、提交与撤回](sdk/PUBLISHING.md)。只提交自己有权分发的材料。插件投稿遵循自己的许可。使用登记账号发起拉取请求，内容放到 `submissions/<插件编号>/<版本>/`。请附上可公开分发的授权说明、使用场景、权限、兼容范围和演练预期，不直接改写已签名的目录。

建议先在[作者中心](https://libra-co.github.io/danmakuhime-plugins/authors.html)对照目录核验签名、版本和权限。用 `node sdk/author.mjs prepare` 在新目录准备材料，`plan` 核对文件，`submit` 在明确确认摘要后发起投稿。审核后可用 `status` 查看处理进度。提交时请提供可复现的模拟事件，建议在关键步骤写入 `expect` 检查项。

可用 `node sdk/market.mjs check-folder <GitHub账号> <版本目录> market/catalog.json` 预检目录与签名。请先在 [调试页](https://libra-co.github.io/danmakuhime-plugins/debug.html) 或 Node 工具上演练提交的同一个包。

## 改进工具和示例

使用 Node.js 20 或更高版本，在仓库根目录运行 `node --test sdk/test.mjs`。请同步更新示例、类型和说明，给行为变化增加回归用例。SDK、站点和随附模板的贡献按 [MIT](LICENSE) 提供。

修改可选预算检查器时，额外运行 `DH_CHECK_METER=1 node --test sdk/test.mjs`。这个测试需要 Rust 与 Cargo。它使用已知示例和测试生成的模块，不自动执行市场投稿。请勿上传编译产物。

更新 SDK、已签名的市场或调试页面后，运行 `python3 scripts/bundle.py` 重建公开下载包。用 `python3 scripts/bundle.py --check` 核对文件清单和内容一致。解压后的目录会自动查找上一层同名 ZIP，也可用 `python3 scripts/bundle.py --check ../download.zip` 指定下载文件。

仓库根目录本身就是静态站点。有 Python 3 时，在本地运行 `python3 -m http.server 8080 --bind 127.0.0.1` 并访问 `http://localhost:8080/`。浏览器需要支持 Web Crypto 的 Ed25519 验证。不要通过文件协议直接打开页面。纯源码工具箱只包含独立 SDK、文档和市场材料。

## 负责地报告问题

涉及作者身份冒用、账号或密钥泄露时，先使用 GitHub 提供的私密报告入口（如可用）或直接联系项目维护者。公开讨论中只提供受影响的编号和版本。不要上传可用密钥。
