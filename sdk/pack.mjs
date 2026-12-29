// Node.js 20+. Compile modules for inspection only. Never instantiate guest code here.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from "node:crypto";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const [command, ...args] = process.argv.slice(2);
const help =
  "用法见 sdk/README.md。可用命令有 init、keygen、build、pack、sign、check 和 replay。";
import { simulate } from "./replay.mjs";
import { normalize } from "./contract.mjs";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
function main() {
  if (command === "init" && args.length === 4) {
    const [sample, id, author, dir] = args;
    assert(
      [
        "signals",
        "votegrid",
        "interpreter",
        "copilot",
        "backers",
        "avcheck",
      ].includes(sample),
      "请选择文档中的一个模板",
    );
    assert(!id.startsWith("org.danmakuhime."), "请使用自己的插件编号");
    const source = fileURLToPath(
      new URL(sample === "avcheck" ? "./starter/" : "./v3/", import.meta.url),
    );
    const p = {
      ...read(join(source, sample + ".json")),
      id,
      author,
      version: "1.0.0",
    };
    normalize(p);
    const events = read(join(source, "replay.json"));
    simulate(p, events);
    mkdirSync(dir);
    for (const [name, data] of [
      ["manifest.json", p],
      ["replay.json", events],
    ]) {
      writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + "\n", {
        flag: "wx",
      });
    }
    writeFileSync(join(dir, ".gitignore"), "*.pem\n*.key\n.env*\n*.p8\n", {
      flag: "wx",
    });
    console.log(
      "已创建",
      dir,
      "。修改 manifest.json 后，用 replay 命令检查效果。",
    );
    return;
  }
  if (command === "replay" && args.length === 2) {
    const manifest = read(args[0]);
    assert(
      !manifest.publisher,
      "请用源清单演练，签名包请使用 Mac 工具箱并先核对发布者",
    );
    console.log(JSON.stringify(simulate(manifest, read(args[1])), null, 2));
    return;
  }
  if (command === "keygen" && args.length === 1) {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    writeFileSync(
      args[0],
      privateKey.export({ format: "pem", type: "pkcs8" }),
      { mode: 0o600, flag: "wx" },
    );
    console.log("发布者公钥", pub(publicKey));
    return;
  }
  let input, dest, key;
  if (command === "build" && (args.length === 2 || args.length === 3)) {
    input = read(args[0]);
    dest = args[1];
    key = args[2];
    assert(
      [2, 3].includes(input.api) && !input.publisher && !input.wasm,
      "请使用 SDK v2 或 v3 源文件",
    );
  } else if (command === "pack" && (args.length === 3 || args.length === 4)) {
    const [manifest, wasm, out, pem] = args;
    input = read(manifest);
    assert(!input.wasm && !input.publisher, "请使用未打包清单");
    input.wasm = readFileSync(wasm).toString("base64");
    dest = out;
    key = pem;
  } else if (command === "sign" && args.length === 3) {
    input = read(args[0]);
    dest = args[1];
    key = args[2];
    assert(!input.publisher, "请从未签名的包开始");
  } else if (command === "check" && args.length === 1) {
    input = read(args[0]);
  } else {
    throw new Error(help);
  }
  const pkg = normalize(input);
  const message = Buffer.from(
    "DanmakuHime Extension v" + pkg.api + "\n" + JSON.stringify(pkg),
  );
  if (key) {
    const secret = createPrivateKey(readFileSync(key));
    assert.equal(secret.asymmetricKeyType, "ed25519");
    input.publisher = {
      key: pub(createPublicKey(secret)),
      signature: sign(null, message, secret).toString("hex"),
    };
  }
  if (input.publisher) {
    const { key, signature } = input.publisher;
    assert.deepEqual(Object.keys(input.publisher).sort(), ["key", "signature"]);
    assert(/^[a-f0-9]{64}$/.test(key) && /^[a-f0-9]{128}$/.test(signature));
    const publicKey = createPublicKey({
      key: {
        kty: "OKP",
        crv: "Ed25519",
        x: Buffer.from(key, "hex").toString("base64url"),
      },
      format: "jwk",
    });
    assert(
      verify(null, message, publicKey, Buffer.from(signature, "hex")),
      "签名不匹配",
    );
    pkg.publisher = { key, signature };
    console.log("发布者公钥", key);
  } else {
    console.log("未签名");
  }
  const data = JSON.stringify(pkg, null, 2);
  assert(Buffer.byteLength(data) <= 768 * 1024, "包超出限制");
  if (dest) {
    assert.equal(extname(dest), ".dhplugin");
    writeFileSync(dest, data, { flag: "wx" });
  }
  console.log(
    "SDK v" + pkg.api + " · SHA-256",
    createHash("sha256").update(JSON.stringify(pkg)).digest("hex"),
  );
}
function pub(key) {
  return Buffer.from(key.export({ format: "jwk" }).x, "base64url").toString(
    "hex",
  );
}
try {
  main();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
