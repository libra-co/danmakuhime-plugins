// Synthetic, per-run state only. Values can be seeded at the first visit to
// one account + room. No access to any user's database or real grants.
import { requiredPermissions } from "./contract.mjs";
import type {
  Program,
  Widget,
  DataSchema,
  DocumentData,
  Json,
  ReplayEvent,
  ReplayCheck,
  PluginPackage,
  Capability,
} from "./index.js";
import type { Participant, TraceStep } from "./result.js";

type Seed = Extract<ReplayEvent, { kind: "scope" }>["seed"];
interface Room {
  data: DocumentData;
  seen: Set<string>;
  once: Set<string>;
  last: Map<string, number>;
  sums: Map<string, Map<string, number>>;
  number: number;
}
interface Meter {
  w: Widget;
  sums: Map<string, number>;
  delta: number;
  started: Map<string, number>;
  intervals: { start: number; end: number }[];
}
type Visit = Participant & { number: number; widgets: Map<string, Meter> };
function fail(message: string): never {
  throw Error(message);
}
const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const key = (...v: string[]) => JSON.stringify(v);

export function migrate(schema: DataSchema | undefined, seed?: Seed) {
  const data: DocumentData = Object.create(null);
  if (!seed) return data;
  if (!schema || seed.version > schema.version)
    fail("旧数据版本与当前插件不兼容");
  if (
    size(seed.values) > 32768 ||
    Object.keys(seed.values).some((k) => !/^[a-z0-9_]{1,40}$/.test(k))
  )
    fail("请检查旧数据的键和大小");
  Object.assign(data, structuredClone(seed.values));
  for (const step of schema.migrations ?? []) {
    if (step.from < seed.version) continue;
    for (const [from, to] of Object.entries(step.rename ?? {})) {
      if (!Object.hasOwn(data, from)) continue;
      if (Object.hasOwn(data, to)) fail("迁移的目标键已有数据，未改动旧数据");
      data[to] = data[from];
      delete data[from];
    }
    for (const field of step.remove ?? []) delete data[field];
  }
  if (Object.keys(data).length > 256 || size(data) > schema.quota)
    fail("迁移后超出插件配额");
  return data;
}

export class Lab {
  readonly program: Program;
  readonly declared: Capability[];
  readonly required: Set<Capability>;
  readonly listKeys: string[];
  private readonly rooms = new Map<string, Room>();
  private readonly visited = new Map<string, Visit>();
  private readonly reset?: () => void;
  private sources?: Set<string>;
  identity: Participant;
  permissions: Capability[] = [];
  enabled = false;
  connected: boolean;
  undo: { key: string; previous: Json[] } | null = null;
  // before() opens the active room and visit before any event is processed.
  storage!: Room;
  view!: Visit;
  constructor(pkg: PluginPackage, grants?: Capability[], reset?: () => void) {
    if (!pkg.program) fail("演练需要规则清单");
    this.program = pkg.program;
    this.declared = pkg.permissions;
    this.required = requiredPermissions(pkg);
    this.reset = reset;
    this.connected = true;
    this.identity = { account: "demo", room: "demo", session: "demo" };
    this.grant(grants ?? this.declared);
    this.listKeys = [
      ...new Set(
        (this.program.panels ?? []).flatMap((p) =>
          p.blocks.filter((b) => b.kind === "list").map((b) => b.key),
        ),
      ),
    ];
  }
  grant(grants: Capability[]) {
    if (
      new Set(grants).size !== grants.length ||
      !grants.every((g) => this.declared.includes(g))
    )
      fail("演练权限必须来自清单且不可重复");
    this.permissions = grants;
    this.enabled = [...this.required].every((g) => grants.includes(g));
  }
  restart() {
    this.undo = null;
    this.sources?.clear();
    for (const m of this.view?.widgets.values() ?? []) m.started.clear();
    this.reset?.();
  }
  visit(event: ReplayEvent) {
    if (event.kind === "scope") {
      this.restart();
      const { account, room, session } = event;
      this.identity = { account, room, session };
      this.connected = true;
    }
    const { account, room, session } = this.identity;
    const space = key(account, room),
      id = key(account, room, session);
    let storage = this.rooms.get(space);
    const seed = event.kind === "scope" ? event.seed : undefined;
    if (seed && storage) fail("只能在首次进入账号和房间时设置 seed");
    if (!storage) {
      storage = {
        data: migrate(this.program.data, seed),
        seen: new Set(),
        once: new Set(),
        last: new Map(),
        sums: new Map(),
        number: this.rooms.size + 1,
      };
      this.rooms.set(space, storage);
    }
    this.storage = storage;
    if (!this.visited.has(id)) {
      const widgets = new Map<string, Meter>(
        (this.program.widgets ?? []).map((w) => {
          const sums = storage.sums.get(w.id) ?? new Map<string, number>();
          storage.sums.set(w.id, sums);
          return [
            w.id,
            {
              w,
              sums: w.period === "session" ? new Map<string, number>() : sums,
              delta: 0,
              started: new Map(),
              intervals: [],
            },
          ];
        }),
      );
      this.visited.set(id, {
        ...this.identity,
        widgets,
        number: this.visited.size + 1,
      });
    }
    const view = this.visited.get(id);
    if (!view) fail("模拟场次尚未就绪");
    this.view = view;
  }
  before(event: ReplayEvent): NonNullable<ReplayCheck["reason"]> | null {
    this.visit(event);
    if (event.kind === "scope") return "scope";
    if (event.kind === "access") {
      if (event.grants) this.grant(event.grants);
      this.restart();
      if (event.sources) this.sources = new Set(event.sources);
      return "access";
    }
    if (event.kind === "restart") {
      this.restart();
      return "restart";
    }
    if (event.kind !== "connect" && !this.connected) return "offline";
    const external = ["source_chat", "source_support"].includes(event.kind);
    const channel = external
      ? event.platform + "/" + (event.source ?? "example")
      : "";
    if (event.event_id !== undefined) {
      const id = key(channel, event.event_id);
      if (this.storage.seen.has(id)) return "duplicate";
      this.storage.seen.add(id);
    }
    if (event.kind === "connect") this.connected = true;
    else if (event.kind === "disconnect") this.connected = false;
    if (!this.enabled) {
      if (event.kind === "disconnect") this.restart();
      return "permission";
    }
    if (external && this.sources && !this.sources.has(channel)) return "source";
    if (event.kind === "list") {
      if (event.recovered) return "recovered";
      this.edit(event);
      return "list";
    }
    return null;
  }
  snapshot() {
    return this.listKeys.map((k) => JSON.stringify(this.storage.data[k]));
  }
  after(before: string[], kind: ReplayEvent["kind"]) {
    if (kind === "disconnect") this.restart();
    else if (this.undo && this.snapshot().some((x, i) => x !== before[i]))
      this.undo = null;
  }
  edit({ panel, block, op, row }: Extract<ReplayEvent, { kind: "list" }>) {
    const b = this.program.panels?.find((p) => p.id === panel)?.blocks[block];
    if (b?.kind !== "list" || b.public || !b.actions?.includes(op))
      fail("面板未声明此列表操作");
    const data = this.storage.data;
    const rows = data[b.key];
    if (op === "undo") {
      if (this.undo?.key !== b.key) fail("没有可撤销的列表操作");
      data[b.key] = this.undo.previous;
      this.undo = null;
      if (!this.program.data || size(data) > this.program.data.quota)
        fail("撤销后数据超过配额");
      return;
    }
    if (!Array.isArray(rows) || rows.length > 32 || row >= rows.length)
      fail("列表行已变化");
    const previous = rows.slice();
    if (op === "remove") rows.splice(row, 1);
    else {
      const to = op === "first" ? 0 : op === "up" ? row - 1 : row + 1;
      if (to === row || to < 0 || to >= rows.length)
        fail("该项已经位于边界，无法移动");
      rows.splice(to, 0, ...rows.splice(row, 1));
    }
    this.undo = b.actions.includes("undo") ? { key: b.key, previous } : null;
  }
  metrics(widgets: Visit["widgets"], clock: number) {
    return [...widgets.values()].map(({ w, sums, delta }) => {
      const day = w.period === "day" ? Math.floor(clock / 86400) : 0;
      const values = [...sums.entries()]
        .filter(([k]) => JSON.parse(k)[0] === day)
        .map(([, value]) => value);
      return {
        id: w.id,
        value: w.kind === "ranking" ? values.length : (values[0] ?? 0),
        delta,
      };
    });
  }
  verify(
    expect: ReplayCheck,
    step: TraceStep,
    clock: number,
    equal: (a: unknown, b: unknown) => boolean,
  ) {
    const check = (ok: unknown, part: string) => {
      if (!ok)
        fail("第 " + step.index + " 条事件 · expect." + part + " 未达到预期");
    };
    for (const part of ["reason", "connected", "enabled", "applied"] as const)
      if (Object.hasOwn(expect, part))
        check(equal(expect[part], step[part]), part);
    const data = this.storage.data;
    for (const [key, value] of Object.entries(expect.data ?? {}))
      check(Object.hasOwn(data, key) && equal(data[key], value), "data." + key);
    for (const key of expect.absent ?? [])
      check(!Object.hasOwn(data, key), "absent." + key);
    if (expect.metrics) {
      const metrics = this.metrics(this.view.widgets, clock);
      for (const [key, value] of Object.entries(expect.metrics))
        check(
          metrics.some((m) => m.id === key && m.value === value),
          "metrics." + key,
        );
    }
  }
  scopes(clock: number) {
    const output = [];
    for (const { account, room, session, widgets } of this.visited.values()) {
      const metrics = this.metrics(widgets, clock);
      output.push({ account, room, session, metrics });
    }
    return output.sort((a, b) =>
      a.account < b.account
        ? -1
        : a.account > b.account
          ? 1
          : a.room < b.room
            ? -1
            : a.room > b.room
              ? 1
              : a.session < b.session
                ? -1
                : a.session > b.session
                  ? 1
                  : 0,
    );
  }
}
