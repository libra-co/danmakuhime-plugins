// Deterministic two-party rehearsal. Only the caller chooses package files.
// The plan contains data and expectations. No host commands, clocks, tokens
// or network connections are available to either participant.
import { simulate } from "./replay.mjs";
import { verifyPackage } from "./catalog.mjs";
import { normalize, requiredPermissions } from "./contract.mjs";

const need = (ok, message) => {
  if (!ok) throw Error(message);
};
const privateOnly = (row) => ["note", "task"].includes(row.effect);
function assertSubset(actual, expected, path) {
  if (Array.isArray(expected)) {
    need(
      Array.isArray(actual) && actual.length === expected.length,
      path + " 数量不匹配",
    );
    expected.forEach((entry, i) =>
      assertSubset(actual[i], entry, path + "[" + i + "]"),
    );
  } else if (expected && typeof expected === "object") {
    need(
      actual !== null && typeof actual === "object" && !Array.isArray(actual),
      path + " 不是对象",
    );
    if (!Object.keys(expected).length)
      need(!Object.keys(actual).length, path + " 不是空对象");
    for (const [k, v] of Object.entries(expected)) {
      need(Object.hasOwn(actual, k), path + " 缺少 " + k);
      assertSubset(actual[k], v, path + "." + k);
    }
  } else need(Object.is(actual, expected), path + " 与预期不符");
}
const epoch = 1727971200;
export async function rehearseFlow(
  files,
  plan,
  { allowWasm = false, replay } = {},
) {
  need(files.length === 2, "请按发起、接收的顺序提供两个插件");
  need(
    plan &&
      Array.isArray(plan.steps) &&
      plan.steps.length > 0 &&
      plan.steps.length <= 100,
    "steps 需要 1 至 100 条操作",
  );
  const actor = (id, file) => {
    const pkg = normalize(file),
      opt = plan[id] ?? {},
      grants = opt.grants ?? pkg.permissions;
    need(
      pkg.api === 3 && (!pkg.wasm || allowWasm === true),
      "双插件演练仅支持 v3。可信模块还需 --allow-wasm",
    );
    need(
      Array.isArray(grants) &&
        [...requiredPermissions(pkg)].every((p) => grants.includes(p)),
      "缺少必需权限",
    );
    const policy = opt.policy ?? {};
    need(
      Number.isInteger(policy.priority ?? 0) &&
        (policy.priority ?? 0) >= 0 &&
        (policy.priority ?? 0) <= 9 &&
        typeof (policy.quiet ?? false) === "boolean" &&
        typeof (policy.exclusive ?? false) === "boolean",
      "优先级应为 0 到 9，quiet 和 exclusive 应为布尔值",
    );
    const scope = {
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
      result: null,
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
  const replayPackage = (file, project, flags) =>
    file.wasm ? replay(file, project, flags) : simulate(file, project, flags);
  need(actors[0].pkg.id !== actors[1].pkg.id, "请使用两个不同的插件编号");
  const get = (id) => {
    const a = actors.find((x) => x.id === id);
    need(a, "请选择 sender 或 receiver");
    return a;
  };
  const slots = plan.occupied ?? 0;
  need(
    Number.isInteger(slots) && slots >= 0 && slots <= 100,
    "occupied 应为 0 至 100",
  );
  const baseOwner = get(plan.owner ?? "sender");
  const q = [],
    rows = [],
    last = new Map();
  let now = 0,
    serial = 0,
    step;
  async function input(a, e) {
    const events = [...a.events, { ...e, after: now }];
    const result = await replayPackage(
      a.file,
      { events, settings: a.settings, grants: a.grants },
      { allowWasm, trace: true, delivery: true },
    );
    a.events = events;
    a.result = result;
    const tail = result.trace.at(-1);
    return {
      effects: result.effects.slice(tail.effectStart),
      saved: tail.saved,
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
  async function notify(i, status) {
    const send = async (row, value) => {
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
  function take(i) {
    const idx = q.indexOf(i);
    need(idx !== -1, "请求已经失效");
    q.splice(idx, 1);
  }
  function effect(a, e, v, parent) {
    const rule = a.pkg.program.rules.find((r) => r.id === e.rule);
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
  function admit(i) {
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
  async function put(i, verdict) {
    step.outcomes.push(verdict);
    if (verdict === "queued") {
      q.push(i);
      last.set(i.actor.id + "/" + i.rule, now);
    }
    await notify(i, verdict);
  }
  async function process(s) {
    need(
      ["event", "forward", "resolve", "wait"].filter((key) =>
        Object.hasOwn(s, key),
      ).length === 1,
      "每步需要且只能选择一种操作（event、forward、resolve 或 wait）",
    );
    const v = s.event;
    if (v !== undefined) {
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
      const collected = [];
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
    if (!s.forward && !s.resolve) {
      need(s.wait === true, "请指定 event、forward、resolve 或 wait");
      return;
    }
    const row = s.forward ?? s.resolve;
    const current = q.find((i) => i.reference === row.reference);
    if (!current) {
      step.outcomes.push("missing");
      return;
    }
    if (s.resolve) {
      need(
        ["ignored", "failed", "completed", "submitted", "cancelled"].includes(
          row.result,
        ),
        "请明确模拟结果",
      );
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
    const transfer = { kind: "button", content: rule.id, input: current.text };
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
      if (rule.effect !== "marker" || !(error.cause instanceof RangeError))
        throw error;
      step.outcomes.push("rejected");
      return;
    }
    step.matched[a.id] = out.matched;
    step.saved = out.saved;
    const next = out.effects[0] && effect(a, out.effects[0], transfer, current);
    const status = next ? admit(next) : out.saved ? "saved" : "rejected";
    if (out.saved || status === "queued") take(current);
    if (next) await put(next, status);
    else step.outcomes.push(status);
    if (out.saved || status === "queued")
      await notify(current, status === "queued" ? "accepted" : "completed");
  }
  for (const [index, s] of plan.steps.entries()) {
    try {
      need(
        s && Number.isInteger(s.at) && s.at >= now && s.at <= 86400,
        "at 必须是 0 至 86400 的不递减整秒",
      );
      now = s.at;
      step = {
        index: index + 1,
        at: now,
        outcomes: [],
        matched: {},
        saved: false,
        receipts: [],
        expired: [],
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
        need(
          s.expect &&
            typeof s.expect === "object" &&
            !Array.isArray(s.expect) &&
            Object.keys(s.expect).length,
          "expect 应包含检查项",
        );
        const data = Object.fromEntries(
          actors.map((a) => [a.id, a.result.data ?? {}]),
        );
        assertSubset({ ...step, data }, s.expect, "expect");
      }
      rows.push(step);
    } catch (e) {
      throw Error("联动第 " + (index + 1) + " 步 · " + e.message);
    }
  }
  return {
    mode: "simulation",
    actors: actors.map((a) => a.pkg.id),
    checks: plan.steps.filter((s) => s.expect).length,
    steps: rows,
  };
}
