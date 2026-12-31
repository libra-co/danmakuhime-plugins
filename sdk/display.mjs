const receiptLabels = {
  completed: "已完成",
  cancelled: "已取消",
  ignored: "已忽略",
  queued: "等待确认",
  accepted: "已接收",
  failed: "失败",
  expired: "已过期",
  cooldown: "冷却中",
  overflow: "队列已满",
  conflict: "其他插件已接手",
  quiet: "暂停期间跳过",
  empty: "动作内容为空",
  submitted: "已加入播报队列",
};

export const receiptLabel = (status) =>
  Object.hasOwn(receiptLabels, status) ? receiptLabels[status] : status;
export function clockText(until, left) {
  if (!until) return "待开始";
  if (left === undefined) return "计时演练";
  return left
    ? Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0")
    : "时间到";
}
export function buttonCaption(block) {
  const tip =
    block.until !== undefined
      ? clockText(block.until, block.remaining)
      : block.indicator
        ? receiptLabel(block.indicator)
        : "";
  return block.label + (tip ? " · " + tip : "");
}
export function privateText(block) {
  return block.receipt && block.text ? receiptLabel(block.text) : block.text;
}
