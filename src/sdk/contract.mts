// Shared between the offline command line and the browser editor.
// Inspection never instantiates a module. Execution is confined to the opt-in worker.
import type {
  Capability,
  EventKind,
  Effect,
  Program,
  Rule,
  Field,
  DataSchema,
  PluginPackage,
} from "./index.js";
import { entries } from "./values.mjs";
type Declare = (item: { id: string }, path: string, names: string[]) => void;
type Need = (path: string, permission: Capability | undefined) => void;
type Ref = (value: unknown, ...types: Field["kind"][]) => boolean;
import { toWire } from "./version.mjs";
import { desktopEvents } from "./scenario.mjs";
import { inspectWasm } from "./wasm.mjs";
import { compare, versionParts, hostRange } from "./versions.mjs";
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
export const permissions: Capability[] = [
  "chat",
  "support",
  "names",
  "notes",
  "highlight",
  "identity",
  "roles",
  "presence",
  "lifecycle",
  "timer",
  "controls",
  "storage",
  "widgets",
  "tasks",
  "obs",
  "vts",
  "vts_hotkey",
  "speech",
  "reply",
  "service",
  "animation",
  "source_chat",
  "source_support",
  "private_data",
  "panels",
  "service_result",
  "social",
  "handoff",
  "timeline",
  "replay",
  "devices",
  "audio_route",
  "history",
  "receipts",
];
const fields = [
  "id",
  "name",
  "author",
  "description",
  "api",
  "version",
  "requires",
  "permissions",
  "wasm",
  "program",
] as const;
export function canonical<T>(v: T): T;
export function canonical(v: unknown): unknown {
  return Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, canonical(Reflect.get(v, key))]),
        )
      : v;
}
// Keep the Node packer usable on its own, without npm or a copy of the host.
// Check the author-facing declarations before signing. The host still checks
// compatibility, validates the guest ABI and enforces grants at execution time.
export const inputs = new Map(
  entries({
    chat: "chat",
    gift: "support",
    guard: "support",
    superchat: "support",
    enter: "presence",
    follow: "presence",
    like: "social",
    share: "social",
    pk: "social",
    start: "lifecycle",
    stop: "lifecycle",
    connect: "lifecycle",
    disconnect: "lifecycle",
    timer: "timer",
    button: "controls",
    source_chat: "source_chat",
    source_support: "source_support",
    service_result: "service_result",
    devices: "devices",
    history: "history",
    receipt: "receipts",
  } satisfies Record<EventKind, Capability>),
);
export const effects = new Map(
  entries({
    note: "notes",
    task: "tasks",
    handoff: "handoff",
    highlight: "highlight",
    scene: "obs",
    vts: "vts",
    vts_hotkey: "vts_hotkey",
    reply: "reply",
    speech: "speech",
    marker: "timeline",
    save_replay: "replay",
    routed_speech: "audio_route",
    service: "service",
    hearts: "animation",
    confetti: "animation",
    sparkle: "animation",
    comet: "animation",
    aurora: "animation",
  } satisfies Record<Effect, Capability>),
);
const ruleStrings = [
  "id",
  "on",
  "equals",
  "role",
  "metric",
  "add",
  "once",
  "effect",
  "text",
  "label",
  "enabled",
  "notify",
  "minimum",
] as const;
const ruleNumbers = ["cooldown", "member_cooldown", "every"] as const;
const clean = (v: unknown, limit: number): v is string =>
  typeof v === "string" &&
  !!v.trim() &&
  Array.from(v).length <= limit &&
  !/\p{Cc}/u.test(v);
const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
function keys(obj: unknown, names: string[], path: string) {
  assert(
    obj && typeof obj === "object" && !Array.isArray(obj),
    path + " 必须是对象",
  );
  for (const k of Object.keys(obj))
    assert(names.includes(k), path + "." + k + " 是未知字段");
}
const dataKey = (key: unknown): key is string =>
  typeof key === "string" && /^[a-z0-9_]{1,40}$/.test(key);
function validateData(d: DataSchema) {
  keys(d, ["version", "quota", "migrations"], "program.data");
  const migrations = d.migrations ?? [];
  assert(
    integer(d.version, 1, 32) &&
      integer(d.quota, 128, 32768) &&
      Array.isArray(migrations) &&
      migrations.length === d.version - 1,
    "私有数据版本须为 1 至 32，需提供所有迁移，配额为 128 至 32768 字节",
  );
  for (const [i, m] of migrations.entries()) {
    keys(m, ["from", "rename", "remove"], "program.data.migrations");
    const { rename = {}, remove = [] } = m;
    assert(
      m.from === i + 1 &&
        Array.isArray(remove) &&
        rename &&
        typeof rename === "object" &&
        !Array.isArray(rename),
      "请按顺序填写迁移规则",
    );
    const all = [...Object.keys(rename), ...Object.values(rename), ...remove];
    assert(
      all.every(dataKey) &&
        new Set(all).size === all.length &&
        Object.keys(rename).length + remove.length <= 256,
      "迁移键名无效或存在冲突",
    );
  }
}
function validateExtras(
  { rules, data, services = [], panels = [], widgets = [] }: Program,
  declare: Declare,
  need: Need,
  ref: Ref,
) {
  if (data !== undefined) {
    need("program.data", "private_data");
    validateData(data);
  }
  assert(
    Array.isArray(panels) &&
      panels.length <= 4 &&
      Array.isArray(services) &&
      services.length <= 4,
    "每个插件最多 4 个面板和 4 个服务",
  );
  for (const [i, s] of services.entries()) {
    const path = "program.services[" + i + "]";
    declare(s, path, ["id", "label", "kind", "language"]);
    assert(
      clean(s.label, 48) &&
        ["translate", "assistant", "custom"].includes(s.kind) &&
        (s.kind === "translate"
          ? ref(s.language, "text")
          : s.language === undefined || s.language === "") &&
        rules.some((r) => r.effect === "service" && r.service === s.id),
      path + " 需要用途、有效的语言设置与请求规则",
    );
  }
  for (const [i, p] of panels.entries()) {
    const path = "program.panels[" + i + "]";
    declare(p, path, [
      "id",
      "title",
      "columns",
      "accent",
      "blocks",
      "appearance",
    ]);
    if (p.appearance !== undefined) {
      const a = p.appearance;
      keys(a, ["anchor", "motion", "width"], path + ".appearance");
      assert(
        ["left", "center", "right"].includes(a.anchor) &&
          ["none", "rise", "fade", "pulse"].includes(a.motion) &&
          integer(a.width, 25, 100),
        path + " 画面对齐、动效或宽度无效",
      );
    }
    need(path, "panels");
    assert(
      clean(p.title, 40) &&
        integer(p.columns, 1, 4) &&
        typeof p.accent === "string" &&
        /^#[a-f0-9]{6}$/i.test(p.accent) &&
        Array.isArray(p.blocks) &&
        integer(p.blocks.length, 1, 16),
      path + " 名称、列数、主题色或区块数量无效",
    );
    for (const [idx, b] of p.blocks.entries()) {
      const pos = path + ".blocks[" + idx + "]";
      keys(
        b,
        [
          "kind",
          "label",
          "metric",
          "rule",
          "key",
          "public",
          "span",
          "actions",
          "indicator",
          "display",
        ],
        pos,
      );
      if (b.public) need(pos, "widgets");
      if (b.actions !== undefined) {
        assert(
          b.kind === "list" &&
            Array.isArray(b.actions) &&
            b.actions.every((x) =>
              ["first", "up", "down", "remove", "undo"].includes(x),
            ) &&
            new Set(b.actions).size === b.actions.length &&
            (!b.actions.length || b.actions.some((op) => op !== "undo")),
          pos + " 列表操作无效",
        );
        if (b.actions.length) need(pos, "controls");
      }
      assert(
        clean(b.label, 80) &&
          integer(b.span === undefined ? 1 : b.span, 1, p.columns) &&
          (b.public === undefined || typeof b.public === "boolean") &&
          (["rule", "key", "metric"] as const).every(
            (k) => b[k] === undefined || typeof b[k] === "string",
          ),
        pos + " 宽度、标签或可见性无效",
      );
      if (b.indicator !== undefined || b.display !== undefined)
        assert(
          data &&
            b.kind === "button" &&
            !b.public &&
            dataKey(b.indicator) &&
            ["status", "countdown"].includes(b.display),
          pos + " 动态按钮需要私有状态键和样式",
        );
      const metric = widgets.find((w) => w.id === b.metric);
      const manual = rules.find((r) => r.id === b.rule && r.on === "button");
      let valid = false;
      switch (b.kind) {
        case "text":
        case "badge":
          valid = !b.key && !b.rule && !b.metric;
          break;
        case "value":
        case "ring":
        case "bar":
        case "ranking":
          valid =
            !b.key &&
            !b.rule &&
            !!metric &&
            (b.kind === "value" ||
              metric.kind ===
                (["bar", "ring"].includes(b.kind) ? "progress" : "ranking"));
          break;
        case "list":
        case "data":
          valid = !!data && dataKey(b.key) && !b.metric && !b.rule && !b.public;
          break;
        case "button":
        case "input":
          valid =
            !!manual &&
            !b.metric &&
            !b.key &&
            !b.public &&
            !!manual.form === (b.kind === "input");
          break;
      }
      assert(valid, pos + " 类型或引用无效，私有数据和操作不能上屏");
    }
  }
}
function validateExtraRule(
  r: Rule,
  path: string,
  { data, panels = [], services = [] }: Program,
) {
  const remote = ["source_chat", "source_support"].includes(r.on);
  assert(
    !r.platform ||
      (remote && ["bilibili", "twitch", "youtube"].includes(r.platform)),
    path + " 额外来源平台无效",
  );
  assert(
    !remote || ["task", "note", "service", "", undefined].includes(r.effect),
    path + " 额外消息不能直接触发公开操作",
  );
  assert(
    r.form === undefined || typeof r.form === "boolean",
    path + ".form 须为开关",
  );
  if (r.form)
    assert(
      r.on === "button" &&
        panels.some((p) =>
          p.blocks.some((b) => b.kind === "input" && b.rule === r.id),
        ),
      path + " 需绑定输入区块",
    );
  if (r.effect === "service" || r.on === "service_result") {
    assert(
      services.some((s) => s.id === r.service),
      path + " 缺少服务声明",
    );
    if (r.on === "service_result")
      assert(
        [undefined, "", "note", "task"].includes(r.effect),
        path + " 服务回执不能外发",
      );
  } else assert(!r.service, path + " 不需要服务");
  if (
    r.write !== undefined ||
    r.when !== undefined ||
    r.disabled_when !== undefined ||
    r.text?.includes("{data.")
  )
    assert(data, path + " 需声明 data");
  if (r.text?.includes("{data.") || (r.form && r.text?.includes("{input}")))
    assert(
      [undefined, "", "note", "task", "service"].includes(r.effect) ||
        (r.effect === "marker" && r.form && !r.text.includes("{data.")),
      path + " 私有字段和表单输入只能用于私有提醒、待办或逐次确认的服务",
    );
  if (r.when !== undefined) {
    keys(r.when, ["key", "equals"], path + ".when");
    assert(
      dataKey(r.when.key) && Object.hasOwn(r.when, "equals"),
      path + " 数据条件无效",
    );
  }
  if (r.disabled_when !== undefined) {
    keys(r.disabled_when, ["key", "equals"], path + ".disabled_when");
    assert(
      r.on === "button" &&
        dataKey(r.disabled_when.key) &&
        Object.hasOwn(r.disabled_when, "equals"),
      path + " 禁用条件需要有效的手动按钮规则",
    );
  }
  if (r.write !== undefined) {
    keys(r.write, ["key", "op", "value"], path + ".write");
    const { key, op, value } = r.write;
    assert(
      dataKey(key) &&
        ((op === "set" && value != null) ||
          (op === "increment" && Number.isSafeInteger(value)) ||
          (op === "countdown" && integer(value, 1, 86400)) ||
          (op === "leaders" && r.on === "history" && value == null) ||
          (op === "append" &&
            value == null &&
            (r.on !== "button" || r.form) &&
            panels.some((p) =>
              p.blocks.some((b) => b.kind === "list" && b.key === key),
            )) ||
          (["capture", "remove"].includes(op) && value == null)),
      path + " 写入操作无效",
    );
  }
}

function validateProgram(
  program: Program,
  grants: Capability[],
  api: number,
  required?: Set<Capability>,
  installed = false,
) {
  keys(
    program,
    [
      "fields",
      "widgets",
      "rules",
      "places",
      ...(api === 3 ? ["data", "panels", "services", "demo"] : []),
    ],
    "program",
  );
  const { fields = [], widgets = [], rules, places = {} } = program;
  assert(Array.isArray(fields) && fields.length <= 12, "设置项最多 12 个");
  assert(Array.isArray(widgets) && widgets.length <= 6, "组件最多 6 个");
  assert(
    Array.isArray(rules) && rules.length >= 1 && rules.length <= 24,
    "需要 1–24 条规则",
  );
  const ids = new Set<string>();
  function declare(item: { id: string }, path: string, names: string[]) {
    keys(item, names, path);
    assert(
      typeof item.id === "string" &&
        /^[a-z0-9_]{1,40}$/.test(item.id) &&
        !ids.has(item.id),
      path + ".id 无效或重复",
    );
    ids.add(item.id);
  }
  function need(
    path: string,
    permission: Capability | undefined,
  ): asserts permission is Capability {
    assert(permission, path + " 不支持此事件或动作");
    required?.add(permission);
    assert(grants.includes(permission), path + " 缺少 " + permission + " 权限");
  }
  const ref: Ref = (s, ...types) =>
    fields.some((f) => "$" + f.id === s && types.includes(f.kind));
  for (const [i, f] of fields.entries()) {
    const path = "program.fields[" + i + "]";
    declare(f, path, ["id", "kind", "label", "default"]);
    assert(clean(f.label, 40), path + ".label 无效");
    assert(
      (f.kind === "text" && clean(f.default, 80)) ||
        (f.kind === "toggle" && typeof f.default === "boolean") ||
        (["number", "money"].includes(f.kind) &&
          integer(f.default, 1, 100000000)),
      path + " 类型或默认值无效",
    );
  }
  for (const [i, w] of widgets.entries()) {
    const path = "program.widgets[" + i + "]";
    declare(w, path, ["id", "kind", "unit", "title", "goal", "period", "draw"]);
    need(path, "widgets");
    need(path, "storage");
    assert(
      clean(w.title, 40) &&
        ["ranking", "counter", "progress"].includes(w.kind) &&
        ["points", "seconds", "count", "cents"].includes(w.unit) &&
        [undefined, "", "day", "session"].includes(w.period) &&
        (w.draw === undefined || typeof w.draw === "boolean") &&
        (w.goal === undefined || typeof w.goal === "string"),
      path + " 名称、类型、单位或周期无效",
    );
    if (w.kind === "ranking") need(path, "identity");
    if (w.kind === "progress")
      assert(ref(w.goal, "number", "money"), path + ".goal 需要数字或金额设置");
    if (w.unit === "seconds")
      assert(w.kind === "ranking", path + " 计时仅适用于排行");
    if (w.draw)
      assert(
        w.kind === "ranking" && w.period === "session" && w.unit === "count",
        path + " 抽选仅适用于本场次数排行",
      );
  }
  if (api === 3) validateExtras(program, declare, need, ref);
  else
    assert(
      grants.every((x) => permissions.indexOf(x) < 21),
      "新版权限需要 SDK v1 的完整包格式",
    );
  for (const [i, r] of rules.entries()) {
    const path = "program.rules[" + i + "]";
    declare(r, path, [
      ...ruleStrings,
      ...ruleNumbers,
      "reached",
      ...(api === 3
        ? [
            "form",
            "write",
            "when",
            "disabled_when",
            "service",
            "platform",
            "topic",
            "receipt_for",
            "daily_keyword",
            "clip",
          ]
        : []),
    ]);
    for (const name of [
      ...ruleStrings,
      "service",
      "platform",
      "topic",
      "receipt_for",
    ] as const)
      if (r[name] !== undefined)
        assert(typeof r[name] === "string", path + "." + name + " 须为文字");
    for (const name of ruleNumbers)
      if (r[name] !== undefined)
        assert(integer(r[name], 0, 86400), path + "." + name + " 秒数无效");
    assert(
      r.reached === undefined || typeof r.reached === "boolean",
      path + ".reached 须为开关",
    );
    const source = inputs.get(r.on);
    need(path + ".on", source);
    if (api === 3) validateExtraRule(r, path, program);
    if (r.clip !== undefined) {
      keys(r.clip, ["before", "after"], path + ".clip");
      assert(
        ["marker", "save_replay"].includes(r.effect ?? "") &&
          [r.clip.before, r.clip.after].every(
            (x) => Number.isInteger(x) && x >= 0 && x <= 600,
          ) &&
          r.clip.before + r.clip.after > 0,
        path + " 选段前后各 0 至 600 秒，总长度大于零",
      );
    }
    if (r.daily_keyword !== undefined)
      assert(
        typeof r.daily_keyword === "boolean" &&
          (!r.daily_keyword || r.on === "history"),
        path + " 口令补算只适用于历史汇总规则",
      );
    if (r.receipt_for !== undefined)
      assert(
        r.receipt_for &&
          r.on === "receipt" &&
          rules.some((s) => s?.id === r.receipt_for && !!s.effect),
        path + " 回执过滤只允许引用本插件的动作规则",
      );
    if (r.topic)
      assert(
        ["clip", "question", "request", "thanks"].includes(r.topic) &&
          (r.effect === "handoff" ||
            (r.form && program.places?.actions?.includes(r.id))),
        path + " 转交主题或接收入口无效",
      );
    if (["devices", "receipt", "history"].includes(r.on))
      assert(
        !r.metric &&
          (!r.effect ||
            (r.on !== "receipt" && ["task", "note"].includes(r.effect))),
        path + " 历史和设备只允许私有数据与提醒，回执只能写本机数据",
      );
    if (["marker", "save_replay"].includes(r.effect ?? ""))
      assert(
        ["button", "chat", "gift", "guard", "superchat"].includes(r.on),
        path + " 时间线操作只支持主房间或按钮",
      );
    if (r.effect === "save_replay") need(path, "timeline");
    if (r.effect === "routed_speech") need(path, "speech");
    if (r.write?.op === "leaders") need(path, "identity");
    const audience =
      ["chat", "support", "presence", "source_chat", "source_support"].includes(
        source,
      ) || ["like", "share"].includes(r.on);
    if (r.effect === "handoff")
      assert(
        [
          "chat",
          "button",
          "like",
          "share",
          "pk",
          "enter",
          "follow",
          "guard",
          "superchat",
          "gift",
          "timer",
        ].includes(r.on),
        path + " 仅主房互动和手动、定时操作可提出转交",
      );
    if (r.member_cooldown) {
      need(path, "identity");
      need(path, "storage");
      assert(audience, path + " 逐人冷却需要观众事件");
    }
    if (r.minimum)
      assert(
        source === "support" && ref(r.minimum, "money"),
        path + ".minimum 需要付费事件和金额设置",
      );
    for (const name of ["enabled", "notify"] as const)
      if (r[name])
        assert(ref(r[name], "toggle"), path + "." + name + " 需要开关设置");
    if (r.on === "timer")
      assert(integer(r.every, 10, 86400), path + ".every 需要 10–86400 秒");
    if (r.on === "button")
      assert(clean(r.label, 32), path + " 缺少有效按钮名称");
    if (r.equals)
      assert(
        clean(r.equals, 80) &&
          (!r.equals.startsWith("$") || ref(r.equals, "text")),
        path + ".equals 口令或设置无效",
      );
    if (r.role) {
      need(path, "roles");
      assert(
        r.on === "chat" && ["owner", "moderators"].includes(r.role),
        path + " 身份条件只适用于弹幕",
      );
    }
    if (r.metric) {
      const w = widgets.find((w) => w.id === r.metric);
      assert(w, path + ".metric 引用了未知组件 " + r.metric);
      if (w.kind === "ranking") assert(audience, path + " 排行需要观众事件");
      assert(
        ["read", "one", "count", "cents", "begin", "finish"].includes(
          r.add ?? "",
        ) || ref(r.add, "number"),
        path + ".add 增量无效",
      );
      if (r.once)
        assert(
          w.kind === "ranking" && ["day", "session"].includes(r.once),
          path + " 去重周期无效",
        );
      if (r.reached)
        assert(w.kind === "progress", path + " 达标条件需要进度组件");
      if (w.draw)
        assert(
          r.on === "chat" &&
            r.equals &&
            r.add === "one" &&
            r.once === "session",
          path + " 抽选仅支持每人每场一次的免费口令",
        );
      if (["begin", "finish"].includes(r.add ?? ""))
        assert(
          w.unit === "seconds" && r.on === "chat" && r.equals && !r.once,
          path + " 计时需要完整口令",
        );
      else
        assert(
          w.unit !== "seconds" || r.add === "read",
          path + " 计时排行只接受开始、结束或读取",
        );
    } else
      assert(
        (r.effect || r.write) && !r.reached && !r.once,
        path + " 需要可执行的动作或组件",
      );
    if (r.effect) {
      const output = effects.get(r.effect);
      need(path + ".effect", output);
      assert(clean(r.text, 160), path + " 缺少有效动作文字");
      if (output === "animation")
        assert(
          source === "presence" || source === "support" || source === "social",
          path + " 动效需要进场、关注、社交或付费事件",
        );
      if (["scene", "vts", "vts_hotkey"].includes(r.effect))
        assert(
          r.role && r.equals && ref(r.text, "text"),
          path + " 设备动作需要主播或房管的完整口令和固定文字设置",
        );
    }
  }
  for (const w of widgets) {
    const linked = rules.filter((r) => r.metric === w.id);
    if (!installed && w.unit === "seconds") {
      const used = new Set();
      for (const r of linked.filter((r) =>
        ["begin", "finish"].includes(r.add ?? ""),
      )) {
        const key = r.equals?.startsWith("$")
          ? fields.find((f) => "$" + f.id === r.equals)?.default
          : r.equals;
        assert(
          typeof key === "string" && key.trim() && !used.has(key.trim()),
          w.title + " 同一计时组件的口令不能相同",
        );
        used.add(key.trim());
      }
    }
    if (w.unit === "seconds")
      assert(
        ["begin", "finish"].every((add) => linked.some((r) => r.add === add)),
        w.id + " 缺少计时口令",
      );
    if (w.draw) assert(linked.length === 1, w.id + " 需要唯一的抽选口令");
  }
  if (program.demo !== undefined) {
    keys(program.demo, ["events"], "program.demo");
    assert(
      new TextEncoder().encode(JSON.stringify(program.demo)).length <= 65536,
      "随包演练最多 64 KiB",
    );
    desktopEvents(program.demo);
  }
  keys(
    places,
    [
      "tasks",
      "sidebar",
      "summary",
      ...(api === 3 ? ["messages", "actions", "shortcuts"] : []),
    ],
    "program.places",
  );
  for (const [name, list] of Object.entries(places)) {
    if (["messages", "actions", "shortcuts"].includes(name)) {
      if (name === "actions" && list?.length) need("places.actions", "handoff");
      assert(
        Array.isArray(list) &&
          list.length <= 3 &&
          new Set(list).size === list.length &&
          list.every((key) =>
            rules.some(
              (r) =>
                r.id === key &&
                r.on === "button" &&
                !!r.form === (name !== "shortcuts") &&
                (name !== "actions" ||
                  ["", "note", "task", undefined].includes(r.effect) ||
                  (r.effect === "marker" && r.topic === "clip")),
            ),
          ),
        "消息和接收操作需要表单，接收方只能写本机数据、提醒、待办或提出需确认的剪辑标记。快捷键只支持普通按钮",
      );
      continue;
    }
    assert(
      Array.isArray(list) &&
        list.length <= 3 &&
        new Set(list).size === list.length &&
        list.every(
          (id) =>
            widgets.some((w) => w.id === id) ||
            (name !== "summary" && program.panels?.some((p) => p.id === id)) ||
            (name === "tasks" &&
              rules.some((r) => r.id === id && r.on === "button")),
        ),
      "工作区引用重复或无效，仅待办支持手动按钮",
    );
  }
}

export function requiredPermissions(
  pkg: Pick<PluginPackage, "permissions" | "program" | "api">,
) {
  if (!pkg.program) return new Set(pkg.permissions);
  const required = new Set<Capability>();
  validateProgram(pkg.program, pkg.permissions, pkg.api, required);
  return required;
}
export function normalize(src: unknown) {
  return parsePackage(src, false);
}
// For migration diagnostics only. A legacy timing conflict must not prevent
// checking the original signature or inspecting its schema and field names.
export function priorPackage(src: unknown) {
  return parsePackage(src, true);
}
function parsePackage(src: unknown, installed: boolean): PluginPackage {
  // Treat the input as a candidate only inside this validator. No unchecked object escapes.
  const p = { ...toWire(src) } as PluginPackage;
  assert(
    Object.keys(p).every(
      (k) => fields.some((field) => field === k) || k === "publisher",
    ),
    "存在未知字段",
  );
  assert(
    [1, 2, 3].includes(p.api) &&
      typeof p.id === "string" &&
      p.id.length <= 80 &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(p.id),
    "包格式或插件标识无效",
  );
  for (const [key, limit] of entries({
    name: 60,
    author: 60,
    description: 240,
    requires: 120,
    version: 60,
  })) {
    assert(
      typeof p[key] === "string" &&
        p[key].trim() &&
        Array.from(p[key]).length <= limit &&
        !/\p{Cc}/u.test(p[key]),
      key,
    );
  }
  assert(
    Array.isArray(p.permissions) &&
      p.permissions.every((x) => permissions.includes(x)),
    "未知权限",
  );
  versionParts(p.version);
  hostRange(p.requires);
  const grants = permissions.filter((x) => p.permissions.includes(x));
  assert(grants.length === p.permissions.length, "权限不可重复");
  if (p.api === 1) {
    assert(
      !p.program &&
        grants.every((g) => permissions.slice(0, 5).includes(g)) &&
        grants.some((x) => ["chat", "support"].includes(x)) &&
        grants.some((x) => ["notes", "highlight"].includes(x)),
      "旧式模块的权限或声明无效",
    );
  } else {
    validateProgram(p.program, grants, p.api, undefined, installed);
    if (
      grants.some((g) =>
        [
          "timeline",
          "replay",
          "devices",
          "audio_route",
          "history",
          "receipts",
        ].includes(g),
      ) ||
      p.program.rules.some(
        (r) => r.topic || ["leaders", "countdown"].includes(r.write?.op ?? ""),
      ) ||
      p.program.panels?.some((panel) => panel.blocks.some((b) => b.indicator))
    ) {
      const min = /^>= *(\d+\.\d+\.\d+) *(?:,|$)/.exec(p.requires.trim());
      assert(
        p.api === 3 && min && compare(min[1], "0.5.4") >= 0,
        "工作台能力需要 SDK v1 的完整包格式，最低版本请填 >=0.5.4",
      );
    }
    const workflow =
      p.program.demo !== undefined ||
      grants.some((g) => ["social", "handoff"].includes(g)) ||
      (["actions", "messages", "shortcuts"] as const).some(
        (k) => p.program.places?.[k]?.length,
      ) ||
      p.program.panels?.some(
        (panel) =>
          panel.appearance || panel.blocks.some((b) => b.kind === "ring"),
      );
    if (workflow) {
      const min = /^>= *(\d+\.\d+\.\d+) *(?:,|$)/.exec(p.requires.trim());
      assert(
        p.api === 3 && min && compare(min[1], "0.5.3") >= 0,
        "联动、随包演练和画面样式需要 SDK v1 的完整包格式，最低版本请填 >=0.5.3",
      );
    }
    if (
      p.program.panels?.some((q) => q.blocks.some((b) => b.kind === "list")) ||
      p.program.rules.some((r) => r.disabled_when || r.write?.op === "append")
    ) {
      const minimum = /^>=\s*(\d+\.\d+\.\d+)\s*(?:,|$)/.exec(p.requires.trim());
      assert(
        minimum && compare(minimum[1], "0.5.2") >= 0,
        "列表和禁用条件需要 >=0.5.2 的应用版本声明",
      );
    }
    p.program = canonical(p.program);
    p.wasm ??= "";
  }
  assert(
    typeof p.wasm === "string" && (p.api !== 1 || p.wasm),
    "模块必须是 Base64 文字",
  );
  if (p.api === 1 || p.wasm) {
    const decoded = atob(p.wasm);
    const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
    assert(
      bytes.length <= 524288 && btoa(decoded) === p.wasm,
      "模块大小或编码无效",
    );
    inspectWasm(bytes);
  }
  // Preserve the historical signing order for every installed package.
  const { id, name, author, description, version, requires, wasm } = p;
  const base = { id, name, author, description };
  const extra = { version, requires, permissions: grants, wasm };
  const pkg: PluginPackage =
    p.api === 1
      ? { ...base, api: 1, ...extra }
      : { ...base, api: p.api, ...extra, program: p.program };
  assert(
    new TextEncoder().encode(JSON.stringify(pkg, null, 2)).byteLength <=
      768 * 1024,
    "包超出 768 KiB",
  );
  return pkg;
}
