// Kept apart from the signed market examples. Demo assertions are bound to
// the starter's defaults and travel with the generated developer project.
import type { EventKind, Scenario, Platform } from "./index.js";
export const studioStarters = [
  "clipdesk",
  "watchdesk",
  "loyalty",
  "earpiece",
  "stageclock",
  "producer",
];
export const localStarters = [
  "avcheck",
  "rundown",
  "ideas",
  "relay",
  ...studioStarters,
];
export function exampleProject(sample: string, project: Scenario) {
  const s = structuredClone(project),
    events = s.events;
  const last = () => {
    const e = events.at(-1);
    if (!e) throw Error("模板需要至少一条事件");
    return e;
  };
  const extra = (
    kind: EventKind,
    content: string,
    rule: string,
    fields: { viewer?: string; platform?: Platform } = {},
  ) =>
    events.push({
      kind,
      content,
      after: (events.at(-1)?.after ?? 0) + 1,
      ...fields,
      expect: { applied: [rule] },
    });
  switch (sample) {
    case "blank":
      events[0].expect = { metrics: { total: 1 }, applied: ["add"] };
      break;
    case "avcheck":
      last().expect = { metrics: { audio: 3, video: 2 } };
      break;
    case "rundown":
      extra("button", "pause", "pause");
      last().expect = { applied: ["pause"], data: { paused: true } };
      extra("button", "resume", "resume");
      last().expect = { applied: ["resume"], data: { paused: false } };
      break;
    case "signals":
      extra("chat", "画面卡", "main_video", { viewer: "last" });
      last().expect = {
        applied: ["main_video"],
        metrics: { audio: 2, video: 2 },
      };
      break;
    case "votegrid":
      extra("chat", "吃烤肉", "join_0_1", { viewer: "other" });
      extra("source_chat", "吃火锅", "join_1_0", {
        viewer: "fresh",
        platform: "youtube",
      });
      last().expect = {
        applied: ["join_1_0"],
        metrics: { first: 2, second: 2 },
      };
      break;
    case "backers":
      last().expect = { metrics: { paid: 1, remote: 1 } };
      break;
    case "copilot":
      last().expect = { data: { response: "请留意下次开播预告。" } };
      extra("button", "clear", "clear");
      break;
    case "interpreter":
      last().expect = {
        metrics: { done: 1 },
        data: { translated: "来自新加坡的问候" },
      };
      break;
  }
  return s;
}
