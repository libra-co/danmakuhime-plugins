# 直播联动与随包演练

想让主播收集某条弹幕，可以从[灵感收集板](starter/ideas.json)出发。再配合[互动转交台](starter/relay.json)，主播就能把口令交给收集板，或者只在本场记录点赞、分享与 PK。

本页使用 SDK v3 扩展能力，要求弹幕姬 0.5.3 或更新的兼容版本。0.5.4 的新增能力见[工作台与双插件演练](STUDIO.md)。公开客户端下载情况见[版本与迁移](COMPATIBILITY.md)。只做模拟时可独立使用 Node.js 20 以上版本，无需直播账号、主程序或联网。

## 从空目录试一遍

解压工具箱，在根目录运行下列命令。将插件编号和作者替换成自己的名称。

```sh
node sdk/pack.mjs init ideas io.example.ideas "演练作者" ideas
node sdk/pack.mjs build ideas/manifest.json ideas.dhplugin
node sdk/pack.mjs doctor ideas.dhplugin --host 0.5.3
node sdk/pack.mjs replay ideas.dhplugin --demo --trace
node sdk/pack.mjs init relay io.example.relay "演练作者" relay
node sdk/pack.mjs build relay/manifest.json relay.dhplugin
node sdk/pack.mjs replay relay.dhplugin --demo
```

收集板默认模拟加入两个选题和记一次采纳。主播的面板包含文字和操作，`overlay` 只包含进度环。转交台会提议一次文字转交。独立回放不会启动另一个插件，实际接收方由主播亲自选择。

## 让主播找到操作

在 `program` 内将手动规则写入 `rules`。带输入的规则还需要同一个面板的 `input` 区块。位置声明的值都是已有规则编号，每个位置最多 3 项，同一位置不可重复。规则需要短而清楚的 `label`。全局搜索支持已安装插件的名称、编号和操作名，找到后进入对应面板，搜索本身不执行操作。

```json
{
  "places": {
    "messages": ["capture"],
    "actions": ["capture"],
    "shortcuts": ["accept"]
  }
}
```

| 位置 | 对应规则 | 主播能做什么 |
| --- | --- | --- |
| `messages` | `on: "button"`、`form: true`、`controls` | 右键主房间的普通弹幕，编辑并确认最多 256 个字符。输入通过 `input` 提交，不附带原始观众资料 |
| `actions` | 同上，另需 `handoff` | 接收其他插件发来的待办文字。接收规则可更新本地数据或统计，可生成 `note`、`task` 或无效果。0.5.4 的 `clip` 主题还可提议待确认的剪辑标记 |
| `shortcuts` | `on: "button"`，非表单，需要 `controls` | 主播在面板主动分配 ⌥⇧1 到 ⌥⇧9。默认仅在弹幕姬前台使用。0.5.4 可另行启用本场后台键 ⌘⌥⇧1 到 ⌘⌥⇧9。文本编辑、系统输入法组合、确认对话框与按键自动重复不触发 |

```json
{
  "id": "capture",
  "label": "加入选题",
  "on": "button",
  "form": true,
  "write": { "op": "append", "key": "clips" }
}
```

以上片段需要配合 `data` 和 `panels`。完整清单请使用示例。作者不能替主播绑定按键。快捷键绑定到已核对的插件版本，更新后须重新设置。

## 两个插件如何配合

1. 发起方在已声明的规则中使用 `effect: "handoff"` 和 `text`。主房间的弹幕、礼物、上舰、醒目留言、入场、关注、点赞、分享、PK、定时器与普通按钮可触发。发起方不能指定接收方。
2. 两边都声明并取得 `handoff`。主播在待办里核对文字，选择一个来自其他插件的接收操作，再点「确认转交」。只有所选的输入规则会执行。
3. 待办成功消费一次，关闭确认窗口可保留待办。会话变化、停用、撤权和过期都会使旧操作失效。接收方不能直接继续转交、触发设备、联网或公开输入。接收的文字可能保存在该插件的本地数据中。

验收时连接一个授权的测试房间，给收集板和转交台授予各自必需权限。在普通弹幕里右键收集一条，再用「想看幕后」触发待办，分别试试忽略和确认。清单已满时应先处理现有条目，再重试待办。不要在演练文件中保存真实观众聊天。

## 订阅社交互动

三类事件都要声明 `social`。`like` 代表一条点赞消息，`share` 代表一次分享通知，`pk` 的正文是平台提供的状态。事件是否可用取决于上游。点赞消息数量不等同于平台展示的总点赞数。角色、昵称和匿名观众标识仍各自受权限制约。点赞或分享未提供观众编号时，仍可计入总数，依赖观众身份的排行和逐人冷却规则会跳过这条记录。PK 状态不含对方账号或房间编号。回补消息可计入统计，不能补发语音或其他实时动作。

```json
{
  "id": "share_thanks",
  "on": "share",
  "effect": "speech",
  "text": "谢谢大家分享直播间",
  "cooldown": 45
}
```

播报另需 `speech`，仍经过主播的执行确认。

## 控制观众画面

在 `program.panels[]` 使用可选的 `appearance`。`anchor` 可为 `left`、`center`、`right`，`width` 为 25 到 100 的整数百分比，`motion` 可为 `none`、`rise`、`fade`、`pulse`。面板进入时播放一次，尊重系统的减少动态效果设置。`ring` 绑定带目标的进度组件，只有明确声明为公开的区块才进入面板的 OBS 预览。独立的指标组件仍由主播决定是否单独上屏。

```json
{
  "id": "board",
  "title": "本场采纳",
  "columns": 1,
  "accent": "#7971df",
  "appearance": {"anchor": "right", "width": 74, "motion": "rise"},
  "blocks": [{"kind": "ring", "metric": "ideas", "label": "本场采纳", "public": true}]
}
```

## 给每个版本交付演练

`program.demo` 只接受含 `events` 的对象，1 到 50 条，压缩为 UTF-8 JSON 后最多 64 KiB。整包仍限 768 KiB。可包含 `expect` 断言。不要将设置、密钥、登录信息、真实事件或未公开数据放入模板。打包前使用新的文件名，已经签名的包不能就地更换演练。

```sh
node sdk/pack.mjs attach-demo ideas/manifest.json ideas/replay.json ideas/reviewed.json
node sdk/pack.mjs build ideas/reviewed.json ideas-next.dhplugin
node sdk/pack.mjs replay ideas-next.dhplugin --demo
```

投稿时将最终清单作为 `manifest.json` 提交，`replay.json` 与随包演练保持一致。独立作者可以随新版本一起分发，不需要申请客户端内置示例。未内嵌的旧包仍可使用精确匹配的已审演练或手动导入模拟数据。通用事件无法保证命中业务规则。

[开发者诊断](DEBUGGING.md)包含升级对比和错误码。[投稿步骤](PUBLISHING.md)包含签名与审核。
