// Deterministic author preview. No networking. Only the opt-in worker supplies
// a selector. A service_result must be supplied explicitly by the fixture.
import { Lab } from "./lab.mjs";
import { asScenario } from "./scenario.mjs";
import { canonical, inputs, normalize } from "./contract.mjs";
import type {
  DataSchema,
  DataWrite,
  DocumentData,
  Frame,
  Rule,
  Program,
  Settings,
  Panel,
} from "./index.js";
import type {
  SimulationOptions,
  TraceStep,
  ReplayResult,
  TracedResult,
  DisplayBlock,
  DisplayCard,
  PreviewEffect,
} from "./result.js";
import { messageOf, isRecord } from "./values.mjs";

type Resolve = (ref?: string) => Settings[string] | undefined;
type EventValue = Omit<Frame, "event_id" | "session" | "room" | "recovered">;
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const short = (s: string, n: number) => [...s].slice(0, n).join("");
const bytes = (o: unknown) =>
  new TextEncoder().encode(JSON.stringify(o)).byteLength;
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const clean = (v: unknown, limit: number) =>
  short(String(v).replace(/\p{Cc}/gu, ""), limit);
function text(v: unknown) {
  return v == null
    ? ""
    : clean(typeof v === "object" ? JSON.stringify(v) : v, 256);
}
function settings(program: Program, provided: Settings) {
  const fields = program.fields || [],
    out: Settings = Object.create(null);
  check(
    provided &&
      typeof provided === "object" &&
      !Array.isArray(provided) &&
      bytes(provided) <= 8192,
    "请检查演练设置",
  );
  for (const key of Object.keys(provided))
    check(
      fields.some((f) => f.id === key),
      "未知设置 " + key,
    );
  for (const f of fields) {
    const v = Object.hasOwn(provided, f.id) ? provided[f.id] : f.default;
    check(
      f.kind === "toggle"
        ? typeof v === "boolean"
        : f.kind === "text"
          ? typeof v === "string" &&
            v.trim() &&
            [...v].length <= 80 &&
            !/\p{Cc}/u.test(v)
          : typeof v === "number" &&
            Number.isInteger(v) &&
            v > 0 &&
            v <= 100000000,
      "无效设置 " + f.id,
    );
    out[f.id] = v;
  }
  return out;
}
function mutate(
  schema: DataSchema | undefined,
  data: DocumentData,
  change: DataWrite,
  event: EventValue,
) {
  check(schema, "缺少私有数据配置");
  const k = change.key;
  if (change.op === "remove") delete data[k];
  else if (change.op === "capture") data[k] = event.input ?? event.content;
  else if (change.op === "countdown") data[k] = event.time + change.value;
  else if (change.op === "leaders")
    data[k] = structuredClone(event.details?.leaders ?? []);
  else if (change.op === "append") {
    const rows = (data[k] ??= []);
    if (!Array.isArray(rows)) throw Error("请检查列表所绑定的私有数据");
    const value = (event.input ?? event.content).trim();
    if (value && rows.length < 32) rows.push(short(value, 256));
  } else if (change.op === "increment") {
    const n = Object.hasOwn(data, k) ? data[k] : 0;
    check(
      typeof n === "number" &&
        Number.isSafeInteger(n) &&
        Number.isSafeInteger(n + change.value),
      "私有值不是安全整数",
    );
    data[k] = n + change.value;
  } else if (change.op === "set") data[k] = structuredClone(change.value);
  check(
    Object.keys(data).length <= 256 && bytes(data) <= schema.quota,
    "演练数据超过配置配额",
  );
}
function format(
  rule: Rule,
  event: EventValue,
  total: number,
  options: Settings,
  data: DocumentData,
) {
  check(rule.text && rule.effect, "动作缺少文本");
  if (["vts_hotkey", "scene", "vts"].includes(rule.effect))
    return String(options[rule.text.slice(1)]).trim();
  const tokens: Settings = Object.assign(Object.create(null), options, {
    text: event.content,
    name: event.name ?? "观众",
    value: total,
    count: event.count,
    yuan: (total / 100).toFixed(2),
  });
  if (event.input != null) tokens.input = event.input;
  if (["devices", "receipt", "history"].includes(event.kind))
    tokens.status = event.content;
  if (event.platform) tokens.platform = event.platform;
  const rendered = rule.text
    .replace(/\{([^}]*)\}/g, (_, k: string) =>
      k.startsWith("data.") ? text(data[k.slice(5)]) : text(tokens[k]),
    )
    .replace(/\p{Cc}/gu, "");
  if (rule.form && rule.effect === "marker" && [...rendered].length > 160)
    throw new RangeError(
      "剪辑标记含模板文字最多 160 字，请精简后重试或改用私人待办",
    );
  return short(
    rendered,
    ["note", "task"].includes(rule.effect)
      ? 512
      : rule.effect === "handoff"
        ? 256
        : 160,
  );
}
function disabled(r: Rule | undefined, data: DocumentData, ref: Resolve) {
  if (!r) return true;
  const stored = r.write ? data[r.write.key] : undefined;
  return (
    (r.enabled && !ref(r.enabled)) ||
    (r.when && !equal(data[r.when.key] ?? null, r.when.equals)) ||
    (r.disabled_when &&
      equal(data[r.disabled_when.key] ?? null, r.disabled_when.equals)) ||
    (r.write?.op === "append" &&
      stored != null &&
      (!Array.isArray(stored) || stored.length >= 32))
  );
}
function panelBlocks(
  panel: Panel,
  cards: DisplayCard[],
  data: DocumentData,
  broadcast: boolean,
  lab?: Lab,
  ref?: Resolve,
  clock = 0,
) {
  const blocks = panel.blocks
    .filter((b) => !broadcast || b.public)
    .map((b) => {
      const out: DisplayBlock = {
        kind: b.kind,
        span: b.span ?? 1,
        label: b.label,
      };
      if (!broadcast) {
        check(lab && ref, "缺少演练上下文");
        out.public = !!b.public;
        if (b.indicator) {
          const stored = data[b.indicator];
          if (b.display === "countdown")
            out.until =
              typeof stored === "number" &&
              Number.isSafeInteger(stored) &&
              stored > 0
                ? stored
                : 0;
          else out.indicator = text(data[b.indicator]);
          if (out.until !== undefined)
            out.remaining = Math.max(0, out.until - (1727971200 + clock));
        }
        if (
          b.kind === "data" &&
          lab.program.rules.some(
            (r) =>
              r.on === "receipt" &&
              r.write?.key === b.key &&
              r.write.op === "capture",
          )
        )
          out.receipt = true;
        if (b.rule) {
          out.rule = b.rule;
          if (
            disabled(
              lab.program.rules.find((r) => r.id === b.rule),
              data,
              ref,
            )
          )
            out.disabled = true;
        }
        if (b.kind === "list") {
          const values = data[b.key] ?? [];
          out.invalid = !Array.isArray(values) || values.length > 32;
          out.rows = (Array.isArray(values) ? values : [])
            .slice(0, 32)
            .map((v) => ({
              text: text(
                typeof v === "string" ? v : isRecord(v) ? v.text : undefined,
              ),
              detail: text(isRecord(v) ? v.detail : undefined),
            }));
          out.actions = b.actions ?? [];
          out.undo = lab.undo?.key === b.key;
        }
        if (b.kind === "data") out.text = text(data[b.key]);
      }
      if (b.metric) {
        const card = cards.find((c) => c.id === b.metric);
        check(card, "未知组件");
        Object.assign(out, {
          unit: card.unit,
          value: card.value,
          goal: card.goal,
        });
        if (b.kind === "ranking") out.top = card.top;
      }
      return out;
    });
  return blocks.length
    ? {
        columns: panel.columns,
        accent: panel.accent,
        blocks,
        ...(panel.appearance ? { appearance: panel.appearance } : {}),
      }
    : null;
}
function applyProposal(
  schema: DataSchema | undefined,
  data: DocumentData,
  patch: unknown,
) {
  if (patch === undefined) return;
  check(
    schema &&
      isRecord(patch) &&
      Object.keys(patch).every((k) => k === "put" || k === "remove"),
    "模块只可提交已授权的私有数据修改",
  );
  const { put = {}, remove = [] } = patch;
  check(
    put &&
      typeof put === "object" &&
      !Array.isArray(put) &&
      Array.isArray(remove),
    "检查数据提案 put 和 remove",
  );
  const keys = [...Object.keys(put), ...remove];
  check(
    keys.length <= 32 &&
      new Set(keys).size === keys.length &&
      keys.every((k) => typeof k === "string" && /^[a-z0-9_]{1,40}$/.test(k)),
    "数据提案最多 32 个不重复的合法键",
  );
  for (const k of remove) delete data[k];
  Object.assign(data, put);
  check(
    Object.keys(data).length <= 256 && bytes(data) <= schema.quota,
    "模块提案超过私有存储配额",
  );
}

function resultForSelector(
  response: unknown,
  api: number,
  rules: Rule[],
): { rules: string[]; data?: unknown } {
  if (response === undefined) return { rules: [] };
  const result = Array.isArray(response) ? { rules: response } : response;
  check(
    (Array.isArray(response) || api === 3) &&
      isRecord(result) &&
      Object.keys(result).every((k) => k === "rules" || k === "data") &&
      Array.isArray(result.rules),
    "模块应返回规则 ID 数组或 SDK v1 的 {rules,data} 对象",
  );
  check(
    result.rules.every((id) => rules.some((r) => r.id === id)) &&
      new Set(result.rules).size === result.rules.length,
    "选择器返回了未知或重复的规则 ID",
  );
  return { rules: result.rules, data: result.data };
}

export function simulate(
  manifest: unknown,
  events: unknown,
  options: SimulationOptions & { trace: true },
): TracedResult;
export function simulate(
  manifest: unknown,
  events: unknown,
  options?: SimulationOptions,
): ReplayResult;
export function simulate(
  manifest: unknown,
  events: unknown,
  { select, reset, trace = false, delivery = false }: SimulationOptions = {},
): ReplayResult {
  const pkg = normalize(manifest);
  check(
    pkg.api !== 1 && (!pkg.wasm || typeof select === "function"),
    "此包包含 WebAssembly。仅对可信包使用 replay 包名.dhplugin 场景.json --allow-wasm",
  );
  const scenario = asScenario(events),
    p = pkg.program;
  const lab = new Lab(pkg, scenario.grants, reset);
  trace ||= scenario.trace === true;
  const steps: TraceStep[] = [],
    viewers = new Map<string, string>(),
    sources = new Map<string, string>();
  function alias(map: Map<string, string>, key: string, prefix: string) {
    const assigned = map.get(key) ?? prefix + (map.size + 1);
    map.set(key, assigned);
    return assigned;
  }
  const options = settings(p, scenario.settings ?? {});
  const ref: Resolve = (key) =>
    typeof key === "string" && key.startsWith("$")
      ? options[key.slice(1)]
      : key;
  const effects: PreviewEffect[] = [],
    commands = new Map<string, Set<string>>();
  for (const r of p.rules)
    if (["begin", "finish"].includes(r.add ?? "")) {
      check(r.metric, "计时需要组件");
      const ids = commands.get(r.metric) ?? new Set<string>(),
        cmd = String(ref(r.equals)).trim();
      check(!ids.has(cmd), "开始与结束口令必须不同");
      ids.add(cmd);
      commands.set(r.metric, ids);
    }
  const rows = scenario.events;
  let clock = 0;
  for (const [index, v] of rows.entries()) {
    const external = ["source_chat", "source_support"].includes(v.kind);
    const platform = external ? v.platform : undefined;
    const source = external
      ? JSON.stringify([platform, v.source ?? "example"])
      : "";
    const time = v.after ?? 0;
    clock = Math.max(clock, time);
    let gate;
    try {
      gate = lab.before(v);
    } catch (e) {
      throw Error("第 " + (index + 1) + " 条事件 · " + messageOf(e));
    }
    const {
      permissions,
      storage: { data, once, last },
      view: { widgets },
    } = lab;
    const step: TraceStep | null =
      trace || v.expect
        ? { index: index + 1, kind: v.kind, applied: [], skipped: [] }
        : null;
    if (step) {
      Object.assign(step, lab.identity, {
        connected: lab.connected,
        enabled: lab.enabled,
      });
      if (delivery)
        Object.assign(step, { saved: false, effectStart: effects.length });
      if (trace) steps.push(step);
    }
    const skip = (reason: string, rule?: string) => {
      if (step) step.skipped.push({ reason, ...(rule ? { rule } : {}) });
    };
    if (gate) {
      if (step) {
        step.reason = gate;
        if (gate === "list" && v.kind === "list") step.applied.push(v.op);
        else if (!["scope", "restart", "access"].includes(gate)) skip(gate);
        if (v.expect) lab.verify(v.expect, step, clock, equal);
      }
      continue;
    }
    const snapshot = lab.snapshot();
    let failed = false;
    try {
      if (
        v.kind === "scope" ||
        v.kind === "access" ||
        v.kind === "list" ||
        v.kind === "restart"
      )
        continue;
      const required = inputs.get(v.kind);
      if (!required || !permissions.includes(required)) {
        skip("permission");
        continue;
      }
      if (
        v.kind === "button" &&
        v.input &&
        [...v.input].length > 160 &&
        p.rules.some(
          (r) => r.id === v.content && r.form && r.effect === "marker",
        )
      )
        throw new RangeError("剪辑标记最多 160 字，请精简后重试或改用私人待办");
      const viewer = JSON.stringify([
        lab.storage.number,
        source,
        String(v.viewer ?? "demo"),
      ]);
      const user = [
        "chat",
        "gift",
        "superchat",
        "guard",
        "enter",
        "follow",
        "like",
        "share",
        "source_chat",
        "source_support",
      ].includes(v.kind);
      const e: EventValue = {
        kind: v.kind,
        time: 1727971200 + time,
        ...(v.details != null ? { details: v.details } : {}),
        platform,
        content: short(String(v.content ?? ""), 512),
        input: v.kind === "button" ? v.input : undefined,
        count: Math.max(0, Math.min(100000, Math.trunc(v.count ?? 1))),
        cents: Math.max(0, Math.min(1000000000, Math.trunc(v.cents ?? 0))),
        name: user && permissions.includes("names") ? "演练观众" : undefined,
      };
      const candidates = p.rules.filter(
        (r) =>
          r.on === e.kind &&
          (!r.platform || r.platform === platform) &&
          (r.on !== "service_result" || r.service === v.service),
      );
      if (!candidates.length) {
        skip("subscription");
        continue;
      }
      let chosen, proposal;
      if (pkg.wasm && select) {
        const frame = {
          ...e,
          event_id: "event-" + (index + 1),
          room: "rehearsal-room-" + lab.storage.number,
          session: "rehearsal-session-" + lab.view.number,
          time: 1727971200 + time,
          recovered: !!v.recovered,
          ...(external
            ? {
                source: alias(
                  sources,
                  lab.storage.number + ":" + source,
                  "channel-",
                ),
              }
            : {}),
          ...(e.kind === "service_result" ? { service: v.service } : {}),
          ...(user && permissions.includes("identity")
            ? { viewer: alias(viewers, viewer, "viewer-") }
            : {}),
          ...(!external &&
          user &&
          permissions.includes("roles") &&
          ["owner", "moderator", "viewer"].includes(v.role ?? "")
            ? { role: v.role }
            : {}),
        };
        let decision;
        try {
          decision = resultForSelector(
            select(
              {
                event: frame,
                settings: options,
                ...(p.data ? { data } : {}),
              },
              index + 1,
            ),
            pkg.api,
            p.rules,
          );
        } catch (error) {
          throw Error(
            "第 " +
              (index + 1) +
              " 条事件（" +
              v.kind +
              "） · " +
              messageOf(error),
          );
        }
        chosen = new Set(decision.rules);
        if (step) step.selected = [...chosen];
        if (!chosen.size) {
          skip("selector");
          continue;
        }
        if (!v.recovered) proposal = decision.data;
      }
      for (const r of candidates) {
        if (chosen && !chosen.has(r.id)) {
          skip("selector", r.id);
          continue;
        }
        if (
          (r.form &&
            (e.input == null || !e.input.trim() || /\p{Cc}/u.test(e.input))) ||
          (r.on === "button" && r.id !== e.content) ||
          (r.receipt_for && r.receipt_for !== e.details?.rule) ||
          (r.on === "history" &&
            !!r.daily_keyword !== (e.details?.mode === "daily_keyword")) ||
          (r.enabled && !ref(r.enabled)) ||
          (r.minimum && e.cents < Number(ref(r.minimum))) ||
          (r.equals && e.content.trim() !== String(ref(r.equals)).trim()) ||
          (r.role &&
            !(
              v.role === "owner" ||
              (r.role === "moderators" && v.role === "moderator")
            )) ||
          disabled(r, data, ref)
        ) {
          skip("condition", r.id);
          continue;
        }
        const who = JSON.stringify([r.id, viewer]);
        if (r.member_cooldown) {
          const lastAt = last.get(who);
          if (lastAt !== undefined && time < lastAt + r.member_cooldown) {
            skip("member_cooldown", r.id);
            continue;
          }
          last.set(who, time);
        }
        let total = 0;
        if (r.metric) {
          const m = widgets.get(r.metric);
          check(m, "未知组件");
          const { w, sums } = m;
          const day = w.period === "day" ? Math.floor(time / 86400) : 0;
          const key = JSON.stringify([day, w.kind === "ranking" ? viewer : ""]);
          total = sums.get(key) ?? 0;
          if (["begin", "finish"].includes(r.add ?? "") && v.recovered) {
            skip("recovered", r.id);
            continue;
          }
          if (r.add === "begin") {
            if (m.started.has(viewer)) {
              skip("already_started", r.id);
              continue;
            }
            m.started.set(viewer, time);
          }
          if (!["read", "begin"].includes(r.add ?? "")) {
            let n = Number(
              r.add === "one"
                ? 1
                : r.add === "count"
                  ? e.count
                  : r.add === "cents"
                    ? e.cents
                    : ref(r.add),
            );
            if (r.add === "finish") {
              const start = m.started.get(viewer);
              if (start === undefined || start >= time) {
                skip("not_started", r.id);
                continue;
              }
              m.started.delete(viewer);
              n = time - start;
              m.intervals.push({ start, end: time });
            }
            if (n <= 0) {
              skip("amount", r.id);
              continue;
            }
            if (r.once) {
              const dedup = JSON.stringify([
                who,
                r.once === "day" ? Math.floor(time / 86400) : lab.view.number,
              ]);
              if (once.has(dedup)) {
                skip("once", r.id);
                continue;
              }
              once.add(dedup);
            }
            m.delta += n;
            if (w.period === "day" && r.add === "finish" && time === 86400) {
              const yesterday = JSON.stringify([0, viewer]);
              sums.set(yesterday, (sums.get(yesterday) ?? 0) + n);
            } else {
              total += n;
              sums.set(key, total);
            }
            if (
              r.reached &&
              !(total - n < Number(ref(w.goal)) && total >= Number(ref(w.goal)))
            ) {
              skip("threshold", r.id);
              continue;
            }
          }
        }
        if (v.recovered) {
          skip("recovered", r.id);
          continue;
        }
        if (
          delivery &&
          step &&
          (r.write ||
            (r.metric && r.add !== "read") ||
            (isRecord(proposal) &&
              ((isRecord(proposal.put) && Object.keys(proposal.put).length) ||
                (Array.isArray(proposal.remove) && proposal.remove.length))))
        )
          step.saved = true;
        if (proposal !== undefined) {
          applyProposal(p.data, data, proposal);
          proposal = undefined;
        }
        if (r.write) mutate(p.data, data, r.write, e);
        if (step) step.applied.push(r.id);
        if (r.effect && (!r.notify || ref(r.notify)))
          effects.push({
            effect: r.effect,
            rule: r.id,
            text: format(r, e, total, options, data),
          });
      }
    } catch (error) {
      failed = true;
      throw Error("第 " + (index + 1) + " 条事件 · " + messageOf(error), {
        cause: error,
      });
    } finally {
      lab.after(snapshot, v.kind);
      if (step)
        step.reason = v.recovered
          ? "recovered"
          : step.applied.length
            ? "applied"
            : "ignored";
      if (!failed && v.expect && step) lab.verify(v.expect, step, clock, equal);
    }
  }
  const {
    permissions,
    storage: { data },
    view: { widgets },
  } = lab;
  const cards: DisplayCard[] = Array.from(
    widgets.values(),
    ({ w, sums, delta, intervals }, index) => {
      const day = w.period === "day" ? Math.floor(clock / 86400) : 0;
      const totals = [...sums.entries()]
        .filter(([k]) => JSON.parse(k)[0] === day)
        .map(([, v]) => v)
        .sort((a, b) => b - a);
      return {
        id: w.id,
        title: w.title,
        kind: w.kind,
        unit: w.unit,
        period: w.period || "",
        draw: !!w.draw,
        drawn: 0,
        winners: [],
        goal: Number(ref(w.goal) ?? 0),
        value: w.kind === "ranking" ? totals.length : (totals[0] ?? 0),
        delta,
        top:
          w.kind === "ranking"
            ? totals.slice(0, 5).map((value, i) => ({
                value,
                name: permissions.includes("names")
                  ? "演练观众"
                  : "演练观众 " + (i + 1),
              }))
            : [],
        intervals: intervals
          .reverse()
          .sort((a, b) => b.end - a.end)
          .slice(0, 10)
          .map(({ start, end }, i) => ({
            start: 1727971200 + start,
            end: 1727971200 + end,
            key: "demo-" + index + "-" + i,
            name: permissions.includes("names")
              ? "演练观众"
              : "演练观众 " + (i + 1),
          })),
      };
    },
  );
  for (const panel of p.panels ?? [])
    cards.push({
      id: panel.id,
      title: panel.title,
      kind: "panel",
      value: 0,
      intervals: null,
      delta: 0,
      unit: "count",
      top: [],
      goal: 0,
      panel: panelBlocks(panel, cards, data, false, lab, ref, clock),
      overlay: panelBlocks(panel, cards, data, true),
    });
  return {
    cards,
    effects,
    ...(p.data ? { data } : {}),
    ...(trace ? { trace: steps, scopes: lab.scopes(clock) } : {}),
  };
}
