// Node-only project input. A packaged file must never pick up code from a
// neighbouring project. Even a broken selector link is not "no selector".
import type { Stats } from "node:fs";
import { SDK_MAJOR, toWire } from "./version.mjs";
import { isRecord } from "./values.mjs";
import assert from "node:assert/strict";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

export function selectorPath(root: string) {
  const path = join(root, "selector.wasm");
  return lstatSync(path, { throwIfNoEntry: false }) ? path : undefined;
}

export function readSelector(path: string) {
  const valid = (s: Stats) => s.isFile() && s.size > 0 && s.size <= 512 * 1024;
  const initial = lstatSync(path);
  assert(valid(initial), "模块必须是非空且不超过 512 KiB 的普通文件");
  const fd = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    const retry = "模块正在变化，请重试";
    assert(
      valid(stat) && stat.ino === initial.ino && stat.dev === initial.dev,
      retry,
    );
    const bytes = Buffer.alloc(stat.size);
    assert(readSync(fd, bytes) === stat.size, retry);
    assert(fstatSync(fd).size === stat.size, retry);
    return bytes.toString("base64");
  } finally {
    closeSync(fd);
  }
}

export function sourceInput(
  file: string,
  input: unknown,
  { inspect = false } = {},
) {
  // Defer manifest validation to the caller so doctor can distinguish I/O
  // failures from invalid JSON values and report the right stage.
  if (
    basename(file).toLowerCase() !== "manifest.json" ||
    !isRecord(input) ||
    (input.sdk !== SDK_MAJOR && input.api !== 2 && input.api !== 3) ||
    Object.hasOwn(input, "publisher") ||
    (input.wasm != null && input.wasm !== "")
  )
    return input;
  const path = selectorPath(dirname(file));
  if (!path) return input;
  if (inspect) return { ...toWire(input), wasm: readSelector(path) };
  throw Error(
    "项目含 selector.wasm，请用 pack 清单 模块.wasm 输出.dhplugin 打包后再操作。仅在信任来源时给演练加 --allow-wasm。纯声明项目请移走模块。",
  );
}
