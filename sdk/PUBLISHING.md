# 署名、提交与撤回

应用允许作者直接分发单文件包。公开市场采用审核制。作者控制签名密钥，维护者核对真实提交账号、分发许可和演练结果，再用独立目录密钥批准索引。作者证明表明持有私钥的一方为指定 GitHub 账号签了声明。账号控制权由维护者通过实际提交来核实，签名本身不证明作者的真实姓名或插件质量。

[在线市场](https://libra-co.github.io/danmakuhime-plugins/#market) · [提交入口](https://github.com/libra-co/danmakuhime-plugins/compare) · [反馈与撤回](https://github.com/libra-co/danmakuhime-plugins/issues/new)

## 准备自己的提交

从公开仓库根目录运行。用自己的账号小写名替换 `demo-user`，插件的 `author` 与证明中的作者名称必须一致。示例对新文件生效。更新时继续使用首次创建的同一把私钥，请勿重复生成。

```sh
node sdk/pack.mjs init signals dev.example.feedback "Demo" feedback
node sdk/pack.mjs replay feedback/manifest.json feedback/replay.json
node sdk/pack.mjs keygen "$HOME/.dh-author.pem"
node sdk/market.mjs prove demo-user "Demo" "$HOME/.dh-author.pem" feedback/author.json
node sdk/market.mjs verify-author feedback/author.json
node sdk/pack.mjs build feedback/manifest.json feedback/feedback.dhplugin "$HOME/.dh-author.pem"
node sdk/pack.mjs check feedback/feedback.dhplugin
node sdk/market.mjs check-submission demo-user feedback/author.json feedback/feedback.dhplugin market/catalog.json
```

如果使用模块，将 `build` 替换为 `pack 清单 模块.wasm 输出.dhplugin 私钥路径`。最后的检查需要完整公开仓库或附带目录的 SDK 包。

1. 用提交证明中同一 GitHub 账号，在公开仓库打开拉取请求。只在 `submissions/<插件ID>/<版本>/` 放置证明、签名包、演练数据、说明和分发授权。可提供源清单、可复现构建说明或独立代码仓库地址。没有公开授权的源代码请勿提交。
2. 在说明中列出目标用户、版本范围、场景、逐项权限用途、服务是否可能接收数据、兼容性、已知局限与支持渠道。提供预期演练结果。请勿提交私钥、账号数据、测试日志、直播录音、真实观众数据或含凭据的截图。
3. 维护者审核后才会更新签名目录。先自行核对下载包和摘要。单文件安装不需要等待市场收录。

## 按目录预检

投稿前，推荐在 `submissions/<插件ID>/<版本>/` 放置 `author.json`、一个 `.dhplugin`、`replay.json`、`README.md` 和 `LICENSE`。README 写明上述使用说明和可核对的预期结果，LICENSE 写明你授予的许可。若附上 `manifest.json` 和 `selector.wasm`，工具会核对它们与包内内容一致。

```sh
node sdk/market.mjs check-folder demo-user submissions/dev.example.feedback/1.0.0 market/catalog.json
```

该命令只做本地预检，不执行脚本或客体模块，也不能替你在 GitHub 开 PR。请另行[演练安装包](DEBUGGING.md)。预检会提醒部分密钥文件、日志和构建目录，仍需人工检查待提交的内容。登记过的 GitHub 账号需继续使用原发布密钥。市场目录私钥只由维护者使用。

## 审核与签发

- 维护者从可信版本运行检查工具，核对发起拉取请求的实际账号。不要运行投稿者的脚本或把签名密钥交给自动构建。检查权限是否与文案一致。重点检查公共展示、身份信息、设备动作、服务用途、离线行为和升级兼容性。审核时可要求补充演练材料。
- `market/registry.json` 是维护用清单。`publishers` 放通过核验的作者声明，`items` 记录文件、分类与标签。签名包在 `market/packages/`。每次变更递增 `revision`，更新 `updated`。目录内联安装包，保证断网时仍可核对。一个目录最多 256 个插件、128 个发布方、1024 条撤回，完整文件上限 6 MiB。
- 只有维护者可在隔离环境使用 `node sdk/market.mjs sign market/registry.json "$CATALOG_KEY" market/next.json market/catalog.json`。先验证新目录与变化内容，再将它替换为 `market/catalog.json`。检查命令为 `node sdk/market.mjs verify market/catalog.json` 和 `node --test sdk/test.mjs`。
- 客户端内置目录公钥与初始快照。全量校验通过才接受新目录。低修订号、同修订内容变化、移除旧撤回记录等都会被拒绝。本机点击「检查更新」才会联网读取目录，安装或替换插件仍由用户确认。未联网检查的客户端无法即时得知撤回。
- 证书消息按 `DanmakuHime Publisher v1`、换行、`libra-co/danmakuhime-plugins`、换行、紧凑 JSON 的 `github,name,key` 顺序构成。目录消息使用 `DanmakuHime Marketplace v1`、换行和递归排序后的紧凑 JSON。公钥和签名为小写十六进制 Ed25519。请复用 [官方 CLI](market.mjs) 和[浏览器验证器](catalog.mjs)。

## 下架、密钥遗失和评价

下架只移出列表，已安装的副本不会自动卸载。如需阻止继续运行，移除有问题的条目并把 `{"kind":"digest","value":"原包摘要","reason":"撤回原因"}` 加入 `revocations`。也可用 `publisher` 阻止对应公钥的全部包，或用 `id` 撤回整个插件。撤回记录保留。已核对撤回的客户端停止对应插件并禁止通过安装、备份恢复或回退重新激活。外部另存、已上传的内容和用户自有数据不会被远程删除。

作者私钥无法代为恢复。若遗失或怀疑泄露，请从原账号联系维护者，说明受影响的公钥、编号和版本，避免公开敏感细节。已有签名包不会自动信任新公钥。必要时撤回旧公钥，以新插件编号重新审核。目录公钥轮换需要同时更新可信客户端和独立校验工具。

选择星级会打开 GitHub 公开草稿。用户提交后才会产生评价，标题为 `[review] 插件编号 星数`，星数为 1 至 5。客户端和网站按创建时间倒序读取最近 100 条公开 Issue 和拉取请求，排除拉取请求、被锁定、标记为不计划处理、机器人、发布账号和无效标题，每个账号每个插件只计算最近一条有效评价。评分是社区反馈，不代表已购买或已安装。
