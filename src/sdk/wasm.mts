// A validated module is required. The standard JS module inspection API does
// not expose memory/table limits or function signatures on all target engines.
export function inspectWasm(bytes: Uint8Array<ArrayBuffer>, forReplay = false) {
  const mod = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(mod).length)
    throw Error("插件不可导入外部功能");
  const native = WebAssembly.Module.exports(mod);
  for (const [name, kind] of [
    ["memory", "memory"],
    ["input", "function"],
    ["on_event", "function"],
  ])
    if (!native.some((e) => e.name === name && e.kind === kind))
      throw Error("缺少 " + name);

  let pos = 8;
  const functions: number[] = [],
    signatures: string[] = [];
  const names = new Map<string, number>();
  function read() {
    if (pos >= bytes.length) throw Error("模块被截断");
    return bytes[pos++];
  }
  function number() {
    let n = 0;
    for (let scale = 1; scale <= 2 ** 28; scale *= 128) {
      const b = read();
      n += (b & 127) * scale;
      if (b < 128) return n;
    }
    throw Error("不支持的模块编号");
  }
  function limit(max: number, label: string) {
    const flags = number();
    if (flags > 1) throw Error(label + "只支持非共享的 32 位声明");
    const min = number(),
      upper = flags === 1 ? number() : undefined;
    if (min > max) throw Error(label + "起始大小超过宿主上限 " + max);
    if (forReplay && (upper === undefined || upper > max))
      throw Error(
        "独立演练无法限制未设上限的" +
          label +
          "。请在构建时声明最大值不超过 " +
          max +
          "。",
      );
  }
  let simple = true;
  function types() {
    const params = number();
    // Only two simple function types are relevant. Non-MVP GC encodings
    // are left to the runtime, and never used to infer a valid signature.
    let s = params > 3 ? "?" : "";
    for (let i = 0; i < params; i++) {
      const t = read();
      if (t === 0x63 || t === 0x64) {
        simple = false;
        return "";
      }
      if (params <= 3) s += t === 0x7f ? "i" : t === 0x7e ? "I" : "?";
    }
    return s;
  }
  while (pos < bytes.length) {
    const id = read(),
      size = number(),
      end = pos + size;
    if (id === 1) {
      for (let n = number(); n > 0; n--) {
        if (read() !== 0x60) {
          simple = false;
          break;
        }
        const args = types();
        if (!simple) break;
        const result = types();
        if (!simple) break;
        signatures.push(args + ">" + result);
      }
    } else if (id === 3) {
      for (let n = number(); n > 0; n--) functions.push(number());
    } else if (id === 4) {
      const n = number();
      if (n > 1) throw Error("模块最多使用一张表");
      if (n) {
        if (![0x70, 0x6f].includes(read())) throw Error("不支持的表类型");
        limit(2048, "表");
      }
    } else if (id === 5) {
      if (number() !== 1) throw Error("模块须有一块独立内存");
      limit(64, "内存页");
    } else if (id === 7) {
      for (let n = number(); n > 0; n--) {
        const len = number();
        const key = new TextDecoder().decode(bytes.subarray(pos, pos + len));
        pos += len;
        const kind = read(),
          index = number();
        if (kind === 0) names.set(key, index);
      }
    }
    pos = end;
  }
  if (simple) {
    const input = names.get("input"),
      handler = names.get("on_event");
    if (input === undefined || handler === undefined)
      throw Error("缺少输入或事件导出");
    if (signatures[functions[input]] !== ">i")
      throw Error("input 签名应为 () -> i32");
    if (signatures[functions[handler]] !== "iii>I")
      throw Error("on_event 签名应为 (i32, i32, i32) -> i64");
  } else if (forReplay) throw Error("独立演练需要标准 WebAssembly 函数类型");
  return mod;
}
