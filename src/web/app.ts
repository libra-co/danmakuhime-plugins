import { hasKey, messageOf } from "../sdk/values.mjs";
import { $, all } from "./ui.js";
import { market } from "./discover.js";
import { play } from "./play.js";
import { guide } from "./guide.js";

import { sdk } from "./sdk.js";
const nav = { market, play, guide, sdk };
const titles = {
  market: "插件市场",
  play: "在线演练",
  guide: "开发文档",
  sdk: "开发者 · SDK v1",
};
async function route() {
  if (location.hash === "#content") return $("#content").focus();
  const [main, arg, sub] = location.hash.slice(1).split("/");
  const page = hasKey(nav, main) ? main : "market";
  if ($("#detail", HTMLDialogElement).open)
    $("#detail", HTMLDialogElement).close();
  document.title = titles[page] + " · 弹幕姬插件平台";
  for (const a of all<HTMLAnchorElement>(".mast nav a")) {
    if (a.hash === "#" + page) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  for (const p of Object.keys(nav)) $("#" + p).hidden = p !== page;
  window.scrollTo(0, 0);
  try {
    await nav[page](arg, sub);
  } catch (e) {
    const area = $("#" + page);
    area.querySelector(".load-failure")?.remove();
    const el = document.createElement("p");
    el.className = "load-failure note error";
    el.textContent =
      "页面未能载入。" +
      String(messageOf(e) || e) +
      "。请刷新重试或使用离线工具箱。";
    area.prepend(el);
  }
}
window.addEventListener("hashchange", route);
void route();
