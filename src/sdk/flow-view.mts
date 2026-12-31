import { toWire, assertArtifact } from "./version.mjs";
// Same UI in the public toolkit and desktop lab. Pure DOM, no execution of
// guest modules, no upload and no dependency on the desktop command bridge.
import { rehearseFlow } from "./flow.mjs";
import { isRecord, messageOf, parseJson } from "./values.mjs";
const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  cls?: string,
) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};
const statuses: Record<string, string> = {
  queued: "入队",
  accepted: "接收成功",
  completed: "已处理",
  ignored: "未执行",
  saved: "已保存",
  empty: "内容为空",
  incompatible: "入口不匹配",
  rejected: "拒绝",
  cooldown: "冷却拦截",
  overflow: "队列已满",
  quiet: "暂停期间跳过",
  missing: "请求不存在",
  expired: "已过期",
  conflict: "另一插件优先",
  submitted: "已加入播报队列",
  cancelled: "已取消等待",
  failed: "模拟失败",
};
const label = (k: string) => statuses[k] || k;
const json = (x: unknown) => JSON.stringify(x, null, 2);
const preset: Record<string, (source: unknown) => unknown> = {
  normal: (source) => source,
  replace: () => ({
    occupied: 99,
    steps: [
      {
        at: 0,
        event: { kind: "button", content: "send" },
        expect: { pending: 100, outcomes: ["queued"] },
      },
      {
        at: 2,
        forward: { reference: "request-1", rule: "idea" },
        expect: { pending: 100, outcomes: ["queued"] },
      },
      {
        at: 8,
        resolve: { reference: "request-2", result: "completed" },
        expect: { pending: 99 },
      },
    ],
  }),
  full: () => ({
    occupied: 100,
    steps: [
      {
        at: 0,
        event: { kind: "button", content: "send" },
        expect: { pending: 100, outcomes: ["overflow"] },
      },
    ],
  }),
  marker: () => ({
    steps: [
      {
        at: 0,
        event: { kind: "chat", role: "moderator", content: "留片" },
        expect: { pending: 1 },
      },
      {
        at: 12,
        forward: { reference: "request-1", rule: "selected" },
        expect: { pending: 1, queue: [{ effect: "marker", original: 0 }] },
      },
      {
        at: 16,
        resolve: { reference: "request-2", result: "completed" },
        expect: { pending: 0, data: { sender: { state: "completed" } } },
      },
    ],
  }),
};
export function mountFlow(
  root: HTMLElement,
  {
    sender,
    receiver,
    plan,
  }: { sender: unknown; receiver: unknown; plan: unknown },
  onDirty: (value: boolean) => void = () => {},
) {
  const files: unknown[] = [sender, receiver];
  const fileName = (item: unknown) =>
    isRecord(item) && typeof item.name === "string" ? item.name : "未载入";
  const intro = make(
    "p",
    "默认用房管协作台和剪辑标记台。可替换为两个 SDK v1 声明式清单或安装包。操作仅在模拟房间里执行，不安装、不访问设备。",
  );
  const select = make("select");
  select.setAttribute("aria-label", "选择联动场景");
  for (const [key, title] of Object.entries({
    normal: "房管转交与过期",
    replace: "满队列原位替换",
    full: "拒绝第 101 条请求",
    marker: "按原时刻提议标记",
  }))
    select.append(new Option(title, key));
  const row = make("div", undefined, "dh-flow-row");
  const input = make("textarea");
  input.value = json(plan);
  input.spellcheck = false;
  input.setAttribute("aria-label", "联动脚本 JSON");
  input.rows = 8;
  const edit = make("details");
  edit.append(
    make("summary", "编辑联动脚本"),
    input,
    make(
      "small",
      "at 是从演练开始计算的秒数。每个插件最多 50 条输入，含初始化、转交和状态回执。",
    ),
  );
  const run = make("button", "演练两个插件", "btn primary");
  const reset = make("button", "还原示例", "soft");
  const result = make("div", undefined, "dh-flow-result");
  result.setAttribute("aria-live", "polite");
  let revision = 0,
    dirty = false,
    confirmReset = false;
  // Typing or loading the other side invalidates the rehearsal result,
  // but only a replacement of this same file should cancel its read.
  const loads = [0, 0];
  const invalidateLoads = () => {
    loads[0]++;
    loads[1]++;
  };
  function changed() {
    revision++;
    result.replaceChildren();
    run.disabled = !files.every(Boolean);
    confirmReset = false;
    reset.textContent = "还原示例";
    dirty = input.value !== json(preset[select.value](plan));
    onDirty(dirty);
  }
  const inputs: [HTMLInputElement, HTMLElement, string][] = [];
  for (const [i, text] of ["发起插件", "接收插件"].entries()) {
    const area = make("label");
    const button = make("input");
    button.type = "file";
    button.accept = ".json,.dhplugin";
    button.setAttribute("aria-label", text);
    const name = make("strong", text + " · " + fileName(files[i]));
    inputs.push([button, name, text]);
    button.onchange = async () => {
      const file = button.files?.[0];
      if (!file) return;
      button.value = "";
      files[i] = null;
      changed();
      name.textContent = text + " · 读取中";
      const version = ++loads[i];
      try {
        if (file.size > 768 * 1024) throw Error("安装包不能超过 768 KiB");
        const data = parseJson(await file.text());
        if (file.name.toLowerCase().endsWith(".dhplugin")) assertArtifact(data);
        if (loads[i] !== version) return;
        if (
          !isRecord(data) ||
          toWire(data).api !== 3 ||
          typeof data?.name !== "string" ||
          !data.program ||
          data.wasm
        )
          throw Error(
            "请选择 SDK v1 声明式插件。可信模块请在本机使用 flow --allow-wasm。",
          );
        files[i] = data;
        name.textContent = text + " · " + data.name;
      } catch (e) {
        if (loads[i] === version) {
          name.textContent = text + " · 未载入";
          result.textContent = messageOf(e);
        }
      } finally {
        if (loads[i] === version) run.disabled = !files.every(Boolean);
      }
    };
    area.append(name, button);
    row.append(area);
  }
  input.oninput = changed;
  select.onchange = () => {
    if (dirty) {
      result.textContent = "已保留编辑中的脚本。要使用所选预设，请还原示例。";
      return;
    }
    input.value = json(preset[select.value](plan));
    changed();
  };
  reset.onclick = () => {
    if (dirty && !confirmReset) {
      confirmReset = true;
      reset.textContent = "确认清除脚本改动";
      return;
    }
    invalidateLoads();
    files.splice(0, 2, sender, receiver);
    inputs.forEach(([el, name, text], i) => {
      el.value = "";
      name.textContent = text + " · " + fileName(files[i]);
    });
    input.value = json(preset[select.value](plan));
    changed();
  };
  run.onclick = async () => {
    const version = ++revision;
    result.textContent = "正在本机检查…";
    run.disabled = true;
    try {
      if (!files.every(Boolean)) throw Error("请重新选择两个插件");
      if (new TextEncoder().encode(input.value).length > 512 * 1024)
        throw Error("联动脚本超过 512 KiB");
      const replay = await rehearseFlow(files, parseJson(input.value));
      if (revision !== version) return;
      const head = make(
        "strong",
        replay.steps.length +
          " 步模拟完成 · " +
          (replay.checks ? replay.checks + " 步断言通过" : "没有断言"),
      );
      const list = make("ol");
      for (const step of replay.steps) {
        const item = make("li");
        const statuses = [
          ...step.expired.map(() => "已过期"),
          ...step.outcomes.map(label),
        ];
        const note = step.saved ? " · 本机已写入" : "";
        item.append(
          make("b", step.at + " 秒"),
          make(
            "span",
            (statuses.join("、") || "等待") +
              note +
              " · 队列 " +
              step.pending +
              (step.retryAfter ? " · " + step.retryAfter + " 秒后可重试" : ""),
          ),
        );
        const details = make("details");
        details.append(make("summary", "命中与回执"), make("pre", json(step)));
        item.append(details);
        list.append(item);
      }
      result.replaceChildren(head, list);
    } catch (e) {
      if (revision === version) result.textContent = messageOf(e);
    } finally {
      if (revision === version) run.disabled = false;
    }
  };
  const tools = make("div", undefined, "dh-flow-tools");
  tools.append(select, run, reset);
  root.replaceChildren(intro, row, edit, tools, result);
  return () => {
    revision++;
    invalidateLoads();
    root.replaceChildren();
  };
}
