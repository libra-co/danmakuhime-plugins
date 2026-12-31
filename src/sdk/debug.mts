// The CLI and website use this path to check the exact artifact before replay.
import { asScenario } from "./scenario.mjs";
import { normalize } from "./contract.mjs";
import { simulate } from "./replay.mjs";
import { verifyPackage } from "./catalog.mjs";

import type {
  PlaybackOptions,
  ReplayResult,
  TracedResult,
  WorkerJob,
  WorkerReply,
} from "./result.js";
import { isRecord } from "./values.mjs";

export function replayPackage(
  input: unknown,
  events: unknown,
  options: PlaybackOptions & { trace: true },
): Promise<TracedResult>;
export function replayPackage(
  input: unknown,
  events: unknown,
  options?: PlaybackOptions,
): Promise<ReplayResult>;
export async function replayPackage(
  input: unknown,
  events: unknown,
  {
    allowWasm = false,
    trace = false,
    measure = false,
    delivery = false,
  }: PlaybackOptions = {},
): Promise<ReplayResult> {
  const pkg = normalize(input);
  if (isRecord(input) && Object.hasOwn(input, "publisher"))
    await verifyPackage(pkg, input.publisher);
  const scenario = asScenario(events);
  if (
    pkg.api === 1 &&
    scenario.events.some(
      (e) =>
        e.expect !== undefined ||
        ["scope", "access", "list", "restart"].includes(e.kind),
    )
  )
    throw Error("检查项和状态控制需要规则清单");
  if (!pkg.wasm) return simulate(pkg, scenario, { trace, delivery });
  if (allowWasm !== true)
    throw Error(
      "包内含 WebAssembly，未执行。确认来源可信后才可使用 --allow-wasm。",
    );
  const browser = typeof document !== "undefined";
  const job: WorkerJob = {
    pkg,
    scenario,
    trace: !!trace,
    delivery: !!delivery,
    measure: !browser && measure === true,
  };
  const url = new URL("./worker.mjs", import.meta.url);
  const worker = browser
    ? new Worker(url, { type: "module" })
    : new (await import("node:worker_threads")).Worker(url, {
        workerData: job,
        env: {},
        execArgv: [],
        resourceLimits: {
          maxOldGenerationSizeMb: 48,
          maxYoungGenerationSizeMb: 12,
          stackSizeMb: 2,
        },
      });
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const message = await new Promise<WorkerReply>((resolve, reject) => {
      deadline = setTimeout(
        () => reject(Error("模块演练超时，已终止。请检查循环和输入规模。")),
        3000,
      );
      if ("onmessage" in worker) {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = (e) =>
          reject(Error(e.message || "无法运行演练 Worker，请使用本地 CLI"));
        worker.postMessage(job);
      } else {
        worker.once("message", resolve);
        worker.once("error", reject);
        worker.once("exit", () => reject(Error("演练进程已提前退出")));
      }
    });
    if (!message.ok) throw Error(message.error);
    return message.result;
  } finally {
    clearTimeout(deadline);
    await worker.terminate();
  }
}
