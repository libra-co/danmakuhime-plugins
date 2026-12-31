import { definePlugin, replayPackage } from "../index.js";

export const plugin = definePlugin({
  sdk: 1,
  id: "dev.example.marker",
  name: "精彩时刻",
  author: "Studio",
  version: "1.0.0",
  description: "点击按钮给直播时间线加上标记。",
  requires: ">=0.5.4, <0.6.0",
  permissions: ["controls", "timeline"],
  program: {
    rules: [
      {
        id: "mark",
        on: "button",
        label: "标记此刻",
        effect: "marker",
        text: "精彩时刻",
      },
    ],
  },
});

export function rehearse() {
  return replayPackage(plugin, {
    events: [{ kind: "button", content: "mark" }],
  });
}
