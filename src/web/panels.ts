// Both editors use the same rendering path and the same public projection.
import type {
  DisplayBlock,
  DisplayCard,
  ReplayEvent,
  Program,
} from "../sdk/index.js";
import { buttonCaption, privateText, previewCards } from "../sdk/display.mjs";
import { node, button, addList, ring, meter, format, layout } from "./ui.js";
type Append = (event: ReplayEvent) => void;

function block(
  b: DisplayBlock,
  panel: string,
  index: number,
  appendEvent: Append,
  locked: boolean,
) {
  const el = node("div", "cell");
  el.style.setProperty("--span", String(b.span));
  if (b.kind === "list") {
    addList(el, b, panel, index, appendEvent, locked);
  } else if (b.kind === "button") {
    el.append(
      button(buttonCaption(b), "soft", () =>
        appendEvent({ kind: "button", content: b.rule }),
      ),
    );
  } else if (b.kind === "input") {
    const input = node("input");
    input.maxLength = 256;
    input.placeholder = "只用合成内容尝试";
    input.setAttribute("aria-label", b.label);
    const add = () => {
      if (input.value.trim())
        appendEvent({ kind: "button", content: b.rule, input: input.value });
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) add();
    };
    el.append(
      node("small", "", b.label),
      node("div", "row", input, button("提交", "soft", add)),
    );
  } else if (b.kind === "text" || b.kind === "badge")
    el.append(node("b", b.kind, b.label));
  else {
    el.append(node("small", "", b.label));
    if (b.kind === "data")
      el.append(node("span", "", privateText(b) || "暂无记录"));
    else if (b.kind === "ranking") {
      if (!b.top?.length) el.append("暂无记录");
      for (const r of b.top ?? [])
        el.append(node("p", "", r.name + " · " + format(r.value, b.unit)));
    } else {
      const detail = ["bar", "ring"].includes(b.kind) && b.goal;
      el.append(
        node(
          "strong",
          "",
          format(b.value, b.unit) +
            (detail ? " / " + format(b.goal, b.unit) : ""),
        ),
      );
      if (detail)
        el.append(b.kind === "ring" ? ring(b) : meter(b.value, b.goal));
    }
  }
  if (locked || b.disabled)
    el.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
      "input,button",
    ).forEach((node) => (node.disabled = true));
  return el;
}

/** Only an explicit overlay can enter the public preview. Never infer it
 * from private cards, even for a widget-only plugin. */
export function renderCards(
  area: HTMLElement,
  cards: DisplayCard[],
  live: boolean,
  append: Append,
  program: Program | undefined,
  locked = false,
) {
  const { panels, widgets } = previewCards(cards, program, live);
  for (const { id, title, projection } of panels) {
    const grid = node("div", "board-grid");
    grid.style.setProperty("--cols", String(projection.columns));
    for (const [index, cell] of projection.blocks.entries()) {
      grid.append(block(cell, id, index, append, live || locked));
    }
    if (!grid.childElementCount) continue;
    const box = node(
      "section",
      "board" + (live ? " obs" : ""),
      node("h3", "", title),
      grid,
    );
    box.style.setProperty("--ink", projection.accent);
    if (live) layout(box, projection.appearance);
    area.append(box);
  }
  for (const card of widgets) {
    const cell: DisplayBlock = {
      ...card,
      label: card.title,
      span: 1,
      kind:
        card.kind === "ranking"
          ? "ranking"
          : card.kind === "progress"
            ? "bar"
            : "value",
    };
    area.append(
      node("section", "board", block(cell, card.id, 0, append, true)),
    );
  }
  if (!area.childElementCount)
    area.append(
      node(
        "p",
        "empty",
        live
          ? "当前插件没有声明公开面板区块。单独的统计组件由主播在应用中管理。"
          : "此包没有面板或统计组件，请查看动作与事件记录。",
      ),
    );
  else if (live)
    area.append(node("p", "sub", "只显示允许公开的区块，实际展示需主播确认。"));
}
