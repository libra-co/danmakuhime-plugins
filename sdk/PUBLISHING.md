# 署名、提交与撤回

应用允许作者直接分发单文件包。公开市场采用审核制。作者控制签名密钥，维护者核对真实提交账号、分发许可和演练结果，再用独立目录密钥批准索引。作者证明表明持有私钥的一方为指定 GitHub 账号签了声明。账号控制权由维护者通过实际提交来核实，签名本身不证明作者的真实姓名或插件质量。

[在线市场](https://libra-co.github.io/danmakuhime-plugins/#market) · [提交入口](https://github.com/libra-co/danmakuhime-plugins/compare) · [反馈与撤回](https://github.com/libra-co/danmakuhime-plugins/issues/new)

## 从作者中心开始

[作者中心](https://libra-co.github.io/danmakuhime-plugins/authors.html)可在浏览器里对照签名目录检查安装包、版本、登记公钥和权限变化。文件留在本机。输入公开投稿的编号或链接即可查看审核意见、当前版本与上架情况。按 GitHub 账号查询可找到对应作者的作品、近期 PR 和撤回入口。网站不要求登录，不收取凭据。公开账号名只用于查询，不能授权发布。

下载[离线工具箱](https://libra-co.github.io/danmakuhime-plugins/DanmakuHime-Plugins.zip)，从解压后的根目录运行命令。作者工具使用 Node.js 20 或更高版本。`prepare`、`plan` 和不带 `--confirm` 的 `submit` 可以离线运行。从未登记过的账号开始时，先在项目目录外用 `node sdk/pack.mjs keygen "$HOME/.dh-author.pem"` 生成一次发布密钥并妥善备份。已登记作者请使用原密钥。

### 准备并核对文件

TypeScript 项目请先在项目目录执行 `npm run build`，再回到工具箱目录。投稿检查以生成的 `manifest.json` 和对应签名包为准。传入 `--with-source` 可附上 `plugin.ts` 和 `sdk-types.d.ts` 等指定源码。预检不会运行投稿中的构建脚本、TypeScript 或模块。

准备项目目录 `feedback`，包括未签名的 `manifest.json`、`replay.json`、注明用途、权限和预期结果的 `README.md`，以及允许公开分发的 `LICENSE`。可选模块命名为 `selector.wasm`。先依照[调试指南](DEBUGGING.md)检查最终包和执行预算。示例里的 `demo-user`、编号和路径请换成自己的。

使用选择器时，先运行 `node sdk/pack.mjs doctor feedback/manifest.json` 确认 `guest` 为 `true`。请将编译好的模块本体放入项目目录，空文件或符号链接会阻止投稿。准备好材料后，用 `audit` 核对版本目录中的实际签名包和演练，详见[模块项目检查](DEBUGGING.md#清单旁边有-selectorwasm-时)。

```sh
node sdk/author.mjs prepare demo-user feedback "$HOME/.dh-author.pem" submissions
node sdk/author.mjs plan demo-user submissions/dev.example.feedback/1.0.0
node sdk/author.mjs submit demo-user submissions/dev.example.feedback/1.0.0
```

`prepare` 在新的版本目录生成账号证明和签名安装包，校验清单、演练文件和分发材料。纯声明式项目会重放一次，含模块的投稿预检不会运行模块。默认只包含上述材料和生成文件。显式加 `--with-source` 才会额外复制同目录下的 `selector.c`、`selector.wat`、`selector.rs`、`build.sh`、`plugin.ts`、`sdk-types.d.ts`、`selector.test.ts`、`selector.test.mjs` 和 `check-replay.mjs`。复杂源码树可以手工投稿。请逐个查看文件，清理真实数据、凭据和未经许可的内容。

### 确认并送审

使用 [GitHub CLI](https://cli.github.com/manual/gh_api) 登录与证明一致的 github.com 账号。确认摘要覆盖账号、版本目录、文件名和每份文件的字节。下面第一条命令会把文件公开，在当前账号的公开 fork 中建立投稿分支，并向平台发起可审核的拉取请求。只有同意创建个人 fork 时才添加 `--fork`。平台仓库账号的投稿会使用同仓库的独立分支。把 `FULL_HASH` 替换为刚核对过的完整确认摘要，`123` 替换为返回的编号。

```sh
node sdk/author.mjs submit demo-user submissions/dev.example.feedback/1.0.0 --confirm FULL_HASH --fork
node sdk/author.mjs status 123
node sdk/author.mjs mine
```

- 提交前会重新读取签名目录并核对账号和公钥。工具只写入本次列出的版本目录，使用 [Git 文件树](https://docs.github.com/en/rest/git/trees#create-a-tree)提交已确认的字节并[创建 PR](https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request)。无需把令牌写入项目或传给网页。
- 请求中断时先查看 `mine` 和 GitHub 记录。相同内容可重试，工具会核对现有分支并复用待审稿。已关闭的投稿不会自动重开。
- 需要修改时，在项目中调整，再用不同输出根目录准备同一版本。核对新的文件清单和摘要，使用 `submit` 加 `--revise 123 --confirm NEW_HASH`。工具只允许修订本人同一编号、同一版本的待审分支，不强推，也不自动删除既有材料。需要删除文件时请手工处理。
- 正常更新请保留编号、署名和发布密钥，提升版本并提交新目录。不能降低已有私有数据版本。请写明新增权限和迁移效果。新版本仍需审核和目录签发，用户可自行决定是否更新和授权。
- 已合并且当前目录没有该包时，请向维护者核对签发或下架进度。只有目录里安装包摘要和登记账号均与投稿一致，工具才显示已上架。近期 PR 列表也包括普通文档或工具贡献。
- `node sdk/author.mjs withdraw dev.example.feedback` 使用当前登记账号生成申请链接。填写原因和范围后在 GitHub 提交。维护者核实账号和影响范围后处理。请求撤回时勿附未披露的安全细节。

## 手工准备自己的提交

从解压后的工具箱根目录运行。用自己的账号小写名替换 `demo-user`，插件的 `author` 与证明中的作者名称必须一致。示例对新文件生效。更新时继续使用首次创建的同一把私钥，请勿重复生成。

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

## 投稿预检如何工作

独立插件平台的投稿检查以目标分支上的预检器为准。每个 PR 只新增一个 `submissions/<插件编号>/<版本>/` 目录。最多 256 个文件，单文件上限 2 MiB，投稿总量上限 12 MiB，安装包另限 768 KiB。不接受修改历史版本、链接和子模块。准备说明、许可、身份声明与演练文件。不要混入 SDK 修改或密钥。

检查使用 PR 作者账号核对证明与包签名，验证客户端版本、版本递增、权限、历史登记和撤回状态。内嵌演练应与 `replay.json` 相同，声明式包会执行模拟检查。检查器不会运行投稿内的脚本、构建命令或 WebAssembly。含模块时须由人工核验代码与演练。自动检查不会签发目录、合并或发布。请在投稿说明中写明变更、最低版本、新增权限和数据能否回退。

## 材料和行为分别确认

`prepare` 和 `plan` 在本机显示材料结果、行为状态及含断言的事件数。公开 PR 预检不执行投稿附带的脚本或模块。自动检查通过不表示已审核或上架。平台工具和网页变更在普通 PR 中独立检查，投稿与工具变更应分开提交。

| 核对项 | 检查方法 |
| --- | --- |
| 作者 | 由实际 PR 作者提交，核对发布者声明、签名和已登记账号。新作者首次登记需人工确认 |
| 产物 | 使用可信版本的校验器，核对版本、许可、说明、安装包、演练、清单和模块是否对应 |
| 权限 | 逐项解释为何需要，查看拒绝授权、无设备、断开连接、普通观众尝试管理口令时的结果 |
| 行为 | 检查正例、拒绝例、数据变动、公开投影、重试和过期。按[工作台复验指南](STUDIO.md)在隔离环境运行 `audit`，记录摘要和漏测规则 |
| 更新 | 核对上一版实际签名包、设置重置与迁移。丢失老数据的风险需明确告知 |
| 签发 | 复核最终审核版本并检查撤回列表。合并和目录签发为两个独立状态。改动包、演练或工具后要复验 |

进度通过 `node sdk/author.mjs status PR编号` 或作者中心查询。「需要修改」时沿用同一 PR 修订。只有当前签名目录中的实际包和一致的作者登记才能算作上架。离线工具箱无法确认线上审核进度。

## 审核与签发

- 维护者从可信版本运行检查工具，核对发起拉取请求的实际账号。不要运行投稿者的脚本或把签名密钥交给自动构建。检查权限是否与文案一致。重点检查公共展示、身份信息、设备动作、服务用途、离线行为和升级兼容性。审核时可要求补充演练材料。
- `market/registry.json` 是维护用清单。`publishers` 放通过核验的作者声明，`items` 记录文件、分类与标签。签名包在 `market/packages/`。每次变更递增 `revision`，更新 `updated`。目录内联安装包，保证断网时仍可核对。一个目录最多 256 个插件、128 个发布方、1024 条撤回，完整文件上限 6 MiB。
- 只有维护者可在隔离环境使用 `node sdk/market.mjs sign market/registry.json "$CATALOG_KEY" market/next.json market/catalog.json`。先验证新目录与变化内容，再将它替换为 `market/catalog.json`。检查命令为 `node sdk/market.mjs verify market/catalog.json` 和 `node --test sdk/test.mjs`。
- 客户端内置目录公钥与初始快照。全量校验通过才接受新目录。低修订号、同修订内容变化、移除旧撤回记录等都会被拒绝。本机点击「检查更新」才会联网读取目录，安装或替换插件仍由用户确认。未联网检查的客户端无法即时得知撤回。
- 证书消息按 `DanmakuHime Publisher v1`、换行、`libra-co/danmakuhime-plugins`、换行、紧凑 JSON 的 `github,name,key` 顺序构成。目录消息使用 `DanmakuHime Marketplace v1`、换行和递归排序后的紧凑 JSON。公钥和签名为小写十六进制 Ed25519。请复用 [官方 CLI](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/market.mts) 和[浏览器验证器](https://github.com/libra-co/danmakuhime-plugins/blob/main/src/sdk/catalog.mts)。

## 下架、密钥遗失和评价

下架只移出列表，已安装的副本不会自动卸载。如需阻止继续运行，移除有问题的条目并把 `{"kind":"digest","value":"原包摘要","reason":"撤回原因"}` 加入 `revocations`。也可用 `publisher` 阻止对应公钥的全部包，或用 `id` 撤回整个插件。撤回记录保留。已核对撤回的客户端停止对应插件并禁止通过安装、备份恢复或回退重新激活。外部另存、已上传的内容和用户自有数据不会被远程删除。

作者私钥无法代为恢复。若遗失或怀疑泄露，请从原账号联系维护者，说明受影响的公钥、编号和版本，避免公开敏感细节。已有签名包不会自动信任新公钥。必要时撤回旧公钥，以新插件编号重新审核。目录公钥轮换需要同时更新可信客户端和独立校验工具。

选择星级会打开 GitHub 公开草稿。用户提交后才会产生评价，标题为 `[review] 插件编号 星数`，星数为 1 至 5。客户端和网站按创建时间倒序读取最近 100 条公开 Issue 和拉取请求，排除拉取请求、被锁定、标记为不计划处理、机器人、发布账号和无效标题，每个账号每个插件只计算最近一条有效评价。评分是社区反馈，不代表已购买或已安装。
## 升级和维护人变更

同一 SDK 大版本内优先加入可选字段。插件用 `requires` 明确最低宿主和上限，旧客户端和独立工具箱分别测试。计划弃用时，在兼容表和变更记录中列明替代方案、最后兼容版本和迁移方法。安全撤回按撤回记录处理。没有约定固定天数的兼容或审核时限。

维护人交接先由原账号在公开项目中确认目标维护人、插件编号、当前版本和许可。新维护人用自己的账号和新公钥制作证明。不交换私钥。现有版本不能借交接改变原作者身份或验证公钥。若联系人、公钥或账号无法延续，请使用新编号重新投稿，由主播自主迁移。怀疑密钥泄露时先申请撤回，不要在公开讨论中贴出密钥或观众数据。
