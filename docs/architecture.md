# SDK v1 的工程边界

弹幕姬桌面应用闭源。这个仓库独立维护 SDK、文档、公开目录和作者工具。开发、测试、构建和审阅插件都无需访问桌面仓库。桌面端可以消费公开测试向量和发行物，保持对既有签名包的兼容。

## 从源码到主播面板

| 步骤 | 入口 | 保证 |
| --- | --- | --- |
| 编辑 | [types.ts](../src/sdk/types.ts) · [示例](../src/sdk/examples/marker.ts) | 类型随编译产出，脚手架与独立包共用契约 |
| 清单与版本 | [version.mts](../src/sdk/version.mts) · [contract.mts](../src/sdk/contract.mts) | 源清单只声明 `sdk: 1`，打包时写入桌面格式。已签名内容保持原样 |
| 模拟 | [scenario.mts](../src/sdk/scenario.mts) · [replay.mts](../src/sdk/replay.mts) | 同一套回放规则供网页、SDK、命令行使用。显式授权后才在 Worker 中运行选择器 |
| 展示 | [display.mts](../src/sdk/display.mts) · [panels.ts](../src/web/panels.ts) | 公开预览只取允许公开的区块，私有状态、表单和控制操作留在主播视图 |
| 投稿 | [submission.mts](../src/sdk/submission.mts) · [预检](../src/scripts/review-submission.mts) | 目标分支的工具检查投稿数据，忽略投稿项目中的可执行脚本 |
| 交付 | [stage.py](../scripts/stage.py) · [bundle.py](../scripts/bundle.py) | 按文件清单组装，校验目录和导入引用。公开站点、工具箱、独立包各有边界 |

## 维护约定

- `src/sdk/index.ts` 是独立包的公开入口。浏览器与 Node 共用的路径不在顶层导入 Node 专用模块。CLI、文件系统和 GitHub 认证保留在工具层。
- `sdk/` 保存审阅时有意义的资料，包括规则模板、兼容样例、Schema、说明和可选预算工具。`market/` 保存目录与签名包。不要重写历史包来改变产品版本号。
- `.build/` 仅含本机 TypeScript 编译输出。`dist/` 组装完整开发工具，`dist/pages/` 是唯一可部署目录。`submissions/`、作者私钥、维护脚本和工作区不会进入站点。
- 每次变更执行 `npm run verify`。真实消费测试用隔离缓存从生成的归档离线安装 SDK，编译全部模板、站点示例和指南代码，并校验失败时的行为。WebAssembly 的额外验收可在安装 Rust 后运行 `DH_CHECK_METER=1 npm test`。

## 发布与回退

拉取请求只验证。平台改动合入 `main` 后，由 GitHub Actions 用相同构建生成 Pages 站点。投稿仅触发材料预检，不能直接发包或更新目录。SDK 以下载文件提供，无 npm 发布步骤。

若需要回退站点，优先在 GitHub 的部署记录中恢复上一次通过验收的 Pages 工件。若工件已过期，修复或撤回有问题的提交，再从主分支重新构建。保留旧文章链接、CLI 名称和市场地址。签名目录单独维护，不能回放旧目录覆盖更高的修订号。
