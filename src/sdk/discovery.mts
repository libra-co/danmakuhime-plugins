// Shared by the market, the command palette and the public catalogue.
// Publisher handles stay exact: search never infers authorship from a name.
const tasks = new Map([
  ["让观众排队提问", "排队"],
  ["排队提问", "排队"],
  ["观众排队提问", "排队"],
  ["收集弹幕选题", "选题"],
  ["收集选题", "选题"],
  ["弹幕选题", "选题"],
  ["添加礼物目标", "礼物目标"],
  ["设置礼物目标", "礼物目标"],
  ["让房管切场景", "房管切场景"],
  ["房管切换场景", "房管切场景"],
  ["抽奖", "抽选"],
  ["弹幕抽奖", "弹幕抽选"],
  ["随机抽人", "抽选"],
  ["签到打卡", "签到"],
  ["补签", "补算"],
  ["补算签到", "补算"],
  ["签到补算", "补算"],
  ["历史签到", "补算"],
  ["主播签到", "签到"],
  ["粉丝签到", "签到"],
  ["打卡", "签到"],
  ["番茄钟", "专注"],
  ["专注计时", "专注"],
  ["翻译弹幕", "翻译"],
  ["弹幕翻译", "翻译"],
  ["备份插件", "备份"],
  ["换机", "备份"],
  ["导出插件", "备份"],
  ["存回放", "回放"],
  ["礼物感谢", "感谢"],
  ["感谢礼物", "感谢"],
  ["观众提问", "提问"],
  ["录制标记", "剪辑标记"],
  ["切片标记", "剪辑标记"],
  ["语音分流", "耳返"],
]);
export const suggestedTasks = [
  "让观众排队提问",
  "收集弹幕选题",
  "添加礼物目标",
  "让房管切场景",
  "弹幕抽奖",
  "剪辑标记",
  "粉丝签到",
];
export function searchTerms(value: string) {
  const input = value.normalize("NFKC").toLowerCase().trim();
  if (input.includes("@")) return input.split(/\s+/);
  const plain =
    input
      .replace(/^(?:我想要|我想|我要|怎么|如何|请帮我|帮我)+/u, "")
      .replace(/[?？。]$/u, "")
      .trim() || input;
  const common = tasks.get(plain.replace(/\s+/gu, ""));
  return common ? [common] : plain.split(/\s+/).map((t) => tasks.get(t) ?? t);
}
export function matchesSearch(text: string, query: string) {
  const input = text.normalize("NFKC").toLowerCase();
  const literal = query.normalize("NFKC").trim().toLowerCase();
  return (
    input.includes(literal) ||
    searchTerms(query).every((q) => input.includes(q))
  );
}
