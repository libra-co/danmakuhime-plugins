import type {
  ButtonState,
  ReceiptStatus,
  DisplayCard,
  DisplayPanel,
  Program,
} from "./index.js";
import { hasKey } from "./values.mjs";
/** Keep isolated metrics in the host view, without duplicating metrics already
 * shown in a panel. Public viewers receive only an explicit overlay. */
export function previewCards(
  cards: DisplayCard[],
  program: Program | undefined,
  live: boolean,
) {
  const panels: { id: string; title: string; projection: DisplayPanel }[] = [];
  for (const card of cards) {
    if (card.kind !== "panel") continue;
    const source = live ? card.overlay : card.panel;
    if (!source) continue;
    const blocks = live
      ? source.blocks.filter(
          (b) => !["input", "button", "list", "data"].includes(b.kind),
        )
      : source.blocks;
    if (blocks.length > 0)
      panels.push({
        id: card.id,
        title: card.title,
        projection: { ...source, blocks },
      });
  }
  const used = new Set(
    program?.panels?.flatMap((panel) =>
      panel.blocks.map((block) => block.metric),
    ),
  );
  const widgets = live
    ? []
    : cards.filter((c) => c.kind !== "panel" && !used.has(c.id));
  return { panels, widgets };
}

const receiptLabels: Record<ReceiptStatus, string> = {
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

export const receiptLabel = (status: string) =>
  hasKey(receiptLabels, status) ? receiptLabels[status] : status;
export function clockText(until: number, left?: number) {
  if (!until) return "待开始";
  if (left === undefined) return "计时演练";
  return left
    ? Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0")
    : "时间到";
}
export function buttonCaption(block: ButtonState) {
  const tip =
    block.until !== undefined
      ? clockText(block.until, block.remaining)
      : block.indicator
        ? receiptLabel(block.indicator)
        : "";
  return block.label + (tip ? " · " + tip : "");
}
export function privateText(block: { receipt?: boolean; text?: string }) {
  return block.receipt && block.text ? receiptLabel(block.text) : block.text;
}
