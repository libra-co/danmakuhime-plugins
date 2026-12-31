// A one-request local protocol fixture. No provider, account or model needed.
import { parseJson, isRecord } from "./values.mjs";
import { createServer } from "node:http";
const server = createServer(async (req, res) => {
  function reply(status: number, value: unknown) {
    res.writeHead(status, {
      "Content-Type": "application/json;charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "close",
    });
    res.end(JSON.stringify(value));
  }
  if (
    req.method !== "POST" ||
    req.url !== "/text" ||
    req.headers.origin ||
    req.headers.authorization ||
    req.headers.host !== "127.0.0.1:18762" ||
    !req.headers["content-type"]?.startsWith("application/json")
  ) {
    reply(403, {});
    return;
  }
  try {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 8192) {
        reply(413, {});
        return;
      }
      chunks.push(c);
    }
    const payload = parseJson(Buffer.concat(chunks).toString("utf8"));
    if (!isRecord(payload)) throw Error();
    const { version, text, task, language } = payload;
    if (
      version !== 1 ||
      typeof text !== "string" ||
      !text.trim() ||
      typeof task !== "string" ||
      (task === "translate" && typeof language !== "string") ||
      !["assistant", "translate", "custom"].includes(task)
    )
      throw Error();
    const demo =
      task === "translate"
        ? "本机翻译示例 · " + language + " · " + text
        : task === "assistant"
          ? "本机草稿示例 · 已收到你的问题，谢谢提醒！"
          : "本机文本示例 · " + text;
    reply(200, { text: demo });
    server.close();
  } catch {
    reply(400, {});
  }
});
server.requestTimeout = 5000;
server.headersTimeout = 5000;
server.listen(18762, "127.0.0.1", () =>
  console.log(
    "在插件待办中选择弹幕姬文本接口和本机 HTTP，填写 http://127.0.0.1:18762/text 。处理一次后自动退出。",
  ),
);
