// Deterministic two-party rehearsal. Only the caller chooses package files.
// The plan contains data and expectations. No host commands, clocks, tokens
// or network connections are available to either participant.
import { simulate } from "./replay.mjs";
import { verifyPackage } from "./catalog.mjs";
import { asScenario } from "./scenario.mjs";
import { normalize, requiredPermissions, permissions } from "./contract.mjs";

import type {
  Capability,
  Effect,
  PluginPackage,
  Program,
  ReplayEvent,
  Settings,
  Scenario,
  ReceiptStatus,
  Rule,
} from "./index.js";
import type { TracedResult, PreviewEffect, PlaybackOptions } from "./result.js";
import { isRecord, messageOf } from "./values.mjs";

type Side = "sender" | "receiver";
type ActorOptions = {
  grants?: Capability[];
  settings?: Settings;
  seed?: Extract<ReplayEvent, { kind: "scope" }>["seed"];
  policy?: { priority?: number; quiet?: boolean; exclusive?: boolean };
};
export type FlowCommand = { at: number; expect?: Record<string, unknown> } & (
  | { event: ReplayEvent; to?: Side | "both" }
  | { forward: { reference: string; rule: string; to?: Side } }
  | {
      resolve: {
        reference: string;
        result: "ignored" | "failed" | "completed" | "submitted" | "cancelled";
      };
    }
  | { wait: true }
);
export interface FlowPlan {
  sender?: ActorOptions;
  receiver?: ActorOptions;
  occupied?: number;
  owner?: Side;
  steps: FlowCommand[];
}
type Actor = {
  id: Side;
  file: Record<string, unknown>;
  pkg: PluginPackage & { program: Program };
  events: ReplayEvent[];
  grants: Capability[];
  settings?: Settings;
  policy: NonNullable<ActorOptions["policy"]>;
  result?: TracedResult;
};
type Request = PreviewEffect & {
  actor: Actor;
  topic: Rule["topic"] | "";
  at: number;
  original: number;
  count: number;
  parent?: Request;
  cooldown: number;
  reference: string;
};
type TraceReceipt = {
  actor: Side;
  status: ReceiptStatus;
  effect: Effect;
  rule: string;
  reference: string;
};
export type DeliveryStep = {
  index: number;
  at: number;
  outcomes: string[];
  matched: Partial<Record<Side, string[]>>;
  saved: boolean;
  receipts: TraceReceipt[];
  expired: string[];
  retryAfter?: number;
  pending: number;
  queue: {
    actor: Side;
    reference: string;
    effect: Effect;
    rule: string;
    original: number;
  }[];
};
type VerifiedReplay = (
  file: unknown,
  project: Scenario,
  flags: PlaybackOptions & { trace: true },
) => Promise<TracedResult>;
function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const privateOnly = (row: PreviewEffect) =>
  ["note", "task"].includes(row.effect);
function assertSubset(actual: unknown, expected: unknown, path: string): void {
  if (Array.isArray(expected)) {
    need(
      Array.isArray(actual) && actual.length === expected.length,
      path + " 数量不匹配",
    );
    expected.forEach((entry, i) =>
      assertSubset(actual[i], entry, path + "[" + i + "]"),
    );
  } else if (expected && typeof expected === "object") {
    need(isRecord(actual), path + " 不是对象");
    if (!Object.keys(expected).length)
      need(!Object.keys(actual).length, path + " 不是空对象");
    for (const [k, v] of Object.entries(expected)) {
      need(Object.hasOwn(actual, k), path + " 缺少 " + k);
      assertSubset(actual[k], v, path + "." + k);
    }
  } else need(Object.is(actual, expected), path + " 与预期不符");
}
// Check the entire script before the first event or selector call. An invalid
// resolution must not silently look like an expired or absent request.
function validatePlan(plan: unknown): asserts plan is FlowPlan {
  need(
    isRecord(plan) &&
      Array.isArray(plan.steps) &&
      plan.steps.length > 0 &&
      plan.steps.length <= 100,
    "steps 需要 1 至 100 条操作",
  );
  const side = (value: unknown) => value === "sender" || value === "receiver";
  need(
    plan.owner === undefined || side(plan.owner),
    "owner 应为 sender 或 receiver",
  );
  const slots = plan.occupied === undefined ? 0 : plan.occupied;
  need(
    typeof slots === "number" &&
      Number.isInteger(slots) &&
      slots >= 0 &&
      slots <= 100,
    "occupied 应为 0 至 100",
  );
  for (const id of ["sender", "receiver"]) {
    const options = plan[id];
    if (options === undefined) continue;
    need(isRecord(options), id + " 应为对象");
    if (options.policy !== undefined) {
      const policy = options.policy;
      need(isRecord(policy), id + ".policy 应为对象");
      const priority = policy.priority === undefined ? 0 : policy.priority;
      need(
        typeof priority === "number" &&
          Number.isInteger(priority) &&
          priority >= 0 &&
          priority <= 9 &&
          (policy.quiet === undefined || typeof policy.quiet === "boolean") &&
          (policy.exclusive === undefined ||
            typeof policy.exclusive === "boolean"),
        "优先级应为 0 到 9，quiet 和 exclusive 应为布尔值",
      );
    }
    if (options.grants !== undefined)
      need(
        Array.isArray(options.grants) &&
          options.grants.every((x) => permissions.includes(x)),
        "grants 含未知权限",
      );
    if (options.settings !== undefined)
      need(
        isRecord(options.settings) &&
          Object.values(options.settings).every((v) =>
            ["string", "number", "boolean"].includes(typeof v),
          ),
        "settings 应为设置对象",
      );
    if (options.seed !== undefined)
      asScenario({
        events: [
          {
            kind: "scope",
            room: "local",
            account: "host",
            session: "sample",
            seed: options.seed,
          },
        ],
      });
  }
  let previous = 0;
  for (const [i, item] of plan.steps.entries()) {
    const label = "第 " + (i + 1) + " 步 · ";
    need(
      isRecord(item) &&
        typeof item.at === "number" &&
        Number.isInteger(item.at) &&
        item.at >= previous &&
        item.at <= 86400,
      label + "at 必须是 0 至 86400 的不递减整秒",
    );
    previous = item.at;
    need(
      ["event", "forward", "resolve", "wait"].filter((key) =>
        Object.hasOwn(item, key),
      ).length === 1,
      label + "每步需要且只能选择一种操作（event、forward、resolve 或 wait）",
    );
    if (item.expect !== undefined)
      need(
        isRecord(item.expect) && Object.keys(item.expect).length,
        label + "expect 应包含检查项",
      );
    if (Object.hasOwn(item, "event")) {
      need(isRecord(item.event), label + "event 应为模拟事件对象");
      need(
        item.to === undefined || side(item.to) || item.to === "both",
        label + "请选择 sender、receiver 或 both",
      );
      try {
        asScenario({ events: [{ ...item.event, after: item.at }] });
      } catch (e) {
        throw Error(label + messageOf(e));
      }
    } else if (Object.hasOwn(item, "wait")) {
      need(item.wait === true, label + "wait 应为 true");
    } else {
      const forward = Object.hasOwn(item, "forward");
      const target = forward ? item.forward : item.resolve;
      need(
        isRecord(target) &&
          typeof target.reference === "string" &&
          target.reference.trim(),
        label + "请填写操作的 reference",
      );
      if (forward) {
        need(
          typeof target.rule === "string" && target.rule.trim(),
          label + "请填写接收入口 rule",
        );
        need(
          target.to === undefined || side(target.to),
          label + "请选择 sender 或 receiver",
        );
      } else
        need(
          typeof target.result === "string" &&
            [
              "ignored",
              "failed",
              "completed",
              "submitted",
              "cancelled",
            ].includes(target.result),
          label + "请明确模拟结果",
        );
    }
  }
}

const epoch = 1727971200;
export async function rehearseFlow(
  files: readonly unknown[],
  inputPlan: unknown,
  {
    allowWasm = false,
    replay,
  }: { allowWasm?: boolean; replay?: VerifiedReplay } = {},
) {
  validatePlan(inputPlan);
  const plan = inputPlan;
  need(files.length === 2, "请按发起、接收的顺序提供两个插件");
  const actor = (id: Side, file: unknown): Actor => {
    need(isRecord(file), "请选择插件文件");
    const pkg = normalize(file),
      opt = plan[id] ?? {},
      grants = opt.grants ?? pkg.permissions;
    need(
      pkg.api === 3 && (!pkg.wasm || allowWasm === true),
      "双插件演练需要 SDK v1 的完整包格式。可信模块还需 --allow-wasm",
    );
    need(
      Array.isArray(grants) &&
        [...requiredPermissions(pkg)].every((p) => grants.includes(p)),
      "缺少必需权限",
    );
    const policy = opt.policy ?? {};
    const scope: ReplayEvent = {
      kind: "scope",
      room: "local",
      account: "host",
      session: "sample",
      ...(opt.seed ? { seed: opt.seed } : {}),
    };
    return {
      id,
      file,
      pkg,
      events: [scope],
      grants,
      settings: opt.settings,
      policy,
    };
  };
  const actors = [actor("sender", files[0]), actor("receiver", files[1])];
  for (const a of actors) {
    if (a.file.publisher !== undefined)
      await verifyPackage(a.pkg, a.file.publisher);
    if (a.pkg.wasm)
      need(
        allowWasm && typeof replay === "function",
        "请在本机使用 flow 命令对可信模块显式演练",
      );
  }
  const replayPackage = async (
    file: Record<string, unknown>,
    project: Scenario,
    flags: PlaybackOptions & { trace: true },
  ) => {
    if (!file.wasm) return simulate(file, project, flags);
    need(replay && allowWasm, "模块需要显式授权");
    return replay(file, project, flags);
  };
  need(actors[0].pkg.id !== actors[1].pkg.id, "请使用两个不同的插件编号");
  const get = (id: unknown) => {
    const a = actors.find((x) => x.id === id);
    need(a, "请选择 sender 或 receiver");
    return a;
  };
  const slots = plan.occupied ?? 0;
  const baseOwner = get(plan.owner ?? "sender");
  const q: Request[] = [],
    rows: DeliveryStep[] = [],
    last = new Map<string, number>();
  let now = 0,
    serial = 0,
    step: DeliveryStep;
  async function input(a: Actor, e: ReplayEvent) {
    const events = [...a.events, { ...e, after: now }];
    const result = await replayPackage(
      a.file,
      { events, settings: a.settings, grants: a.grants },
      { allowWasm, trace: true, delivery: true },
    );
    a.events = events;
    a.result = result;
    const tail = result.trace.at(-1);
    need(tail, "演练没有产生记录");
    return {
      effects: result.effects.slice(tail.effectStart),
      saved: !!tail.saved,
      matched: tail.applied,
    };
  }
  for (const a of actors) {
    // Check both identities, signatures and grants even if the fixture never delivers.
    a.result = await replayPackage(
      a.file,
      { events: a.events, settings: a.settings, grants: a.grants },
      { allowWasm, trace: true, delivery: true },
    );
  }
  async function notify(i: Request, status: ReceiptStatus) {
    const send = async (row: Request, value: ReceiptStatus) => {
      const a = row.actor;
      if (!a.pkg.program.rules.some((r) => r.on === "receipt")) return;
      const details = {
        status: value,
        effect: row.effect,
        rule: row.rule,
        reference: row.reference,
      };
      await input(a, { kind: "receipt", content: value, details });
      step.receipts.push({ actor: a.id, ...details });
    };
    await send(i, status);
    if (
      i.parent &&
      [
        "completed",
        "ignored",
        "failed",
        "expired",
        "cancelled",
        "submitted",
      ].includes(status)
    )
      await send(i.parent, status);
  }
  function take(i: Request) {
    const idx = q.indexOf(i);
    need(idx !== -1, "请求已经失效");
    q.splice(idx, 1);
  }
  function effect(
    a: Actor,
    e: PreviewEffect,
    v: ReplayEvent,
    parent?: Request,
  ): Request {
    const rule = a.pkg.program.rules.find((r) => r.id === e.rule);
    need(rule, "动作未绑定规则");
    const topic = rule.topic ?? "";
    return {
      ...e,
      actor: a,
      topic,
      at: now,
      original: parent && topic ? parent.original : now,
      count: parent && topic ? parent.count : (v.count ?? 1),
      parent,
      cooldown: rule.cooldown ?? 0,
      reference: "request-" + ++serial,
    };
  }
  function admit(i: Request): ReceiptStatus {
    if (!i.text.trim()) return "empty";
    if (i.actor.policy.quiet) return "quiet";
    const prior = last.get(i.actor.id + "/" + i.rule);
    if (prior !== undefined && prior + i.cooldown > now) {
      step.retryAfter = prior + i.cooldown - now;
      return "cooldown";
    }
    const other = q.filter((p) => p !== i.parent);
    const own =
      other.filter((p) => p.actor === i.actor).length +
      (baseOwner === i.actor ? slots : 0);
    if (
      other.length + slots >= 100 ||
      (own < other.length + slots && own >= 64)
    )
      return "overflow";
    return "queued";
  }
  async function put(i: Request, verdict: ReceiptStatus) {
    step.outcomes.push(verdict);
    if (verdict === "queued") {
      q.push(i);
      last.set(i.actor.id + "/" + i.rule, now);
    }
    await notify(i, verdict);
  }
  async function process(s: FlowCommand) {
    if ("event" in s) {
      const v = s.event;
      need(
        ![
          "scope",
          "restart",
          "access",
          "receipt",
          "disconnect",
          "connect",
        ].includes(v?.kind),
        "用 flow 操作控制当前场次，不可伪造回执",
      );
      const all = s.to === "both";
      need(
        !all ||
          ![
            "button",
            "list",
            "timer",
            "history",
            "devices",
            "service_result",
          ].includes(v.kind),
        "此事件需要指定一个插件",
      );
      const collected: Request[] = [];
      for (const a of all ? actors : [get(s.to ?? "sender")]) {
        const out = await input(a, v);
        step.matched[a.id] = out.matched;
        step.saved ||= out.saved;
        for (const row of out.effects) collected.push(effect(a, row, v));
      }
      collected.sort(
        (x, y) =>
          (y.actor.policy.priority ?? 0) - (x.actor.policy.priority ?? 0) ||
          (x.actor.pkg.id < y.actor.pkg.id
            ? -1
            : x.actor.pkg.id > y.actor.pkg.id
              ? 1
              : 0),
      );
      const winner =
        all &&
        collected.find((p) => p.actor.policy.exclusive && !p.actor.policy.quiet)
          ?.actor;
      for (const i of collected)
        await put(i, winner && winner !== i.actor ? "conflict" : admit(i));
      if (!collected.length)
        step.outcomes.push(step.saved ? "saved" : "ignored");
      return;
    }
    if ("wait" in s) return;
    const reference =
      "forward" in s ? s.forward.reference : s.resolve.reference;
    const current = q.find((i) => i.reference === reference);
    if (!current) {
      step.outcomes.push("missing");
      return;
    }
    if ("resolve" in s) {
      const row = s.resolve;
      need(
        current.effect !== "handoff" ||
          ["ignored", "cancelled"].includes(row.result),
        "转交前应指定接收入口",
      );
      if (["completed", "submitted"].includes(row.result)) {
        const speech = ["speech", "routed_speech"].includes(current.effect);
        need(
          speech === (row.result === "submitted"),
          "播报入队使用 submitted，其他动作确认完成使用 completed",
        );
      }
      take(current);
      step.outcomes.push(row.result);
      await notify(current, row.result);
      return;
    }
    const row = s.forward;
    const a = get(row.to ?? "receiver"),
      program = a.pkg.program;
    const rule = program.rules.find((r) => r.id === row.rule);
    if (
      current.actor === a ||
      current.effect !== "handoff" ||
      !program.places?.actions?.includes(row.rule) ||
      !rule?.form ||
      (rule.topic && rule.topic !== current.topic)
    ) {
      step.outcomes.push("incompatible");
      return;
    }
    if (rule.effect === "marker" && [...current.text].length > 160) {
      step.outcomes.push("rejected");
      return;
    }
    const transfer: ReplayEvent = {
      kind: "button",
      content: rule.id,
      input: current.text,
    };
    if (rule.topic)
      Object.assign(transfer, {
        count: current.count,
        details: {
          topic: current.topic,
          count: current.count,
          at: epoch + current.original,
          reference: current.reference,
        },
      });
    let out;
    try {
      out = await input(a, transfer);
    } catch (error) {
      if (
        rule.effect !== "marker" ||
        !(error instanceof Error && error.cause instanceof RangeError)
      )
        throw error;
      step.outcomes.push("rejected");
      return;
    }
    step.matched[a.id] = out.matched;
    step.saved = out.saved;
    const next = out.effects[0] && effect(a, out.effects[0], transfer, current);
    const status = next ? admit(next) : out.saved ? "saved" : "rejected";
    if (out.saved || status === "queued") take(current);
    if (next && status !== "saved" && status !== "rejected")
      await put(next, status);
    else step.outcomes.push(status);
    if (out.saved || status === "queued")
      await notify(current, status === "queued" ? "accepted" : "completed");
  }
  for (const [index, s] of plan.steps.entries()) {
    try {
      now = s.at;
      step = {
        index: index + 1,
        at: now,
        outcomes: [],
        matched: {},
        saved: false,
        receipts: [],
        expired: [],
        pending: 0,
        queue: [],
      };
      for (const i of [...q]) {
        if (!privateOnly(i) && now - i.at >= 120) {
          take(i);
          step.expired.push(i.reference);
          await notify(i, "expired");
        }
      }
      await process(s);
      step.pending = slots + q.length;
      step.queue = q.map(({ actor, reference, effect, rule, original }) => ({
        actor: actor.id,
        reference,
        effect,
        rule,
        original,
      }));
      if (s.expect !== undefined) {
        const data = Object.fromEntries(
          actors.map((a) => [a.id, a.result?.data ?? {}]),
        );
        assertSubset({ ...step, data }, s.expect, "expect");
      }
      rows.push(step);
    } catch (e) {
      throw Error("联动第 " + (index + 1) + " 步 · " + messageOf(e));
    }
  }
  return {
    mode: "simulation",
    actors: actors.map((a) => a.pkg.id),
    checks: plan.steps.filter((s) => s.expect).length,
    steps: rows,
  };
}
