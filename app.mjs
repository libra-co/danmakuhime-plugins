import { $, all } from "./ui.mjs";
import { market } from "./discover.mjs";
import { play } from "./play.mjs";
import { guide } from "./guide.mjs";

const nav = { market, play, guide };
const titles = { market: "插件市场", play: "在线演练", guide: "开发文档" };
async function route() {
  if (location.hash === "#content") return $("#content").focus();
  const [main, arg, sub] = location.hash.slice(1).split("/");
  const page = Object.hasOwn(nav, main) ? main : "market";
  if ($("#detail").open) $("#detail").close();
  document.title = titles[page] + " · 弹幕姬插件平台";
  for (const a of all(".mast nav a")) {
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
      String(e.message || e) +
      "。请刷新重试或使用离线工具箱。";
    area.prepend(el);
  }
}
window.addEventListener("hashchange", route);
void route();
