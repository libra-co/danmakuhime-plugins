# 参与弹幕姬插件平台

## 反馈问题

在 [Issues](https://github.com/libra-co/danmakuhime-plugins/issues) 说明应用版本、SDK 版本、插件编号、预期行为与实际结果。优先使用合成事件重现。评价可以在市场选择星级后到 GitHub 确认公开发布。

涉及身份冒用、账号或密钥泄露时，优先使用 GitHub 私密报告入口（如可用）或直接联系维护者。不要公开账号凭据、密钥、个人资料、观众信息或真实录制内容。

## 开发或投稿插件

1. 从[离线工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)开始，按[入门指南](sdk/starter/README.md)或 [TypeScript 示例](sdk/TYPESCRIPT.md)创建自己的项目。
2. 在[调试器](https://libra-co.github.io/danmakuhime-plugins/debug.html)用合成数据演练最终安装包。给成功、拒绝、撤权和异常场景写出预期。
3. 按[署名与投稿](sdk/PUBLISHING.md)准备独立版本目录。用 `node sdk/author.mjs prepare` 生成公开材料，`plan` 逐项核对，`submit` 确认摘要后再提交。密钥存放在项目以外。
4. 用登记账号提交单独的 PR，只新增 `submissions/<插件编号>/<版本>/`。附上使用场景、版本、权限、数据流向、演练预期和分发授权。源码按作者选择的许可分发。
5. 用 `status` 或[作者中心](https://libra-co.github.io/danmakuhime-plugins/authors.html)核对审核结果和收录情况。投稿预检不会运行上传的脚本。审核、合并和签发目录是独立状态。

修改未合并的投稿可以在核对差异后使用 `--revise`。已合并的版本目录不可改写。不要在投稿中修改工作流、SDK 或签名目录。

## 开发平台

克隆公开仓库，使用 Node.js 24+、npm 和 Python 3.9+。本仓库独立构建 TypeScript，兼容性按公开接口、测试向量和实际客户端表现核对。桌面团队可使用同一个公开构建做兼容检查。

```sh
npm ci --ignore-scripts
npm run typecheck
npm run verify
npm run dev
```

在浏览器访问 http://127.0.0.1:48738/ 。预览只提供构建后的站点。下载的工具箱用 Node.js 20+ 即可运行。修复时请添加最小复现输入、预期结果、回归测试和对应说明。SDK、工具和随附示例的贡献按 [MIT](LICENSE) 提供。

- `npm run format` 格式化源码。`npm run verify` 检查格式、严格编译、生成声明、离线安装 SDK、验证模板和投稿预检，并核对打包内容。
- 修改计量器时另跑 `DH_CHECK_METER=1 npm test`。需要 Rust 和 Cargo，首次构建可能需要下载依赖。它只运行已知的测试模块。
- 持有已核验的 Mac 工具箱 0.5.4 时，可用 `DH_NATIVE_CLI="/path/to/dhplugin" npm run verify` 对照所有内置模板的桌面包摘要和模拟结果。请填写本机可执行文件的绝对路径。默认验证无需原生工具。这项测试只重放内置的声明式示例，不会安装插件。
- 模板、类型、Schema 与指南应保持一致。核实公开客户端后再更新 `sdk/capabilities.json` 中的正式版记录。
- 校验下载件时保留原始 ZIP，从解压后的目录运行 `python3 scripts/bundle.py --check ../DanmakuHime-Plugins.zip`。
- 不提交本机构建产物、生成的类型声明和下载归档。历史投稿与已签名的兼容样例保持原字节。平台 PR 合入主分支后，CI 按文件清单生成站点和 SDK。详见[工程边界](https://github.com/libra-co/danmakuhime-plugins/blob/main/docs/architecture.md)。
