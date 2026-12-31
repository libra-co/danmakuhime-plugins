# 弹幕姬插件工具箱 · SDK v1

解压后在此目录使用 Node.js 20 或以上版本。运行 `node sdk/pack.mjs --version` 检查版本。

```sh
node sdk/pack.mjs init blank dev.example.first Studio first --ts
node sdk/pack.mjs replay first/manifest.json first/replay.json
node sdk/pack.mjs build first/manifest.json first.dhplugin
```

编辑 TypeScript 前进到项目目录，运行 `npm install --ignore-scripts`。每次修改 `plugin.ts` 后运行 `npm run build` 重新生成清单。去掉 `--ts` 也可以全程离线编辑 JSON。

从此目录运行 `python3 -m http.server 8000 --bind 127.0.0.1` 可在浏览器打开 http://127.0.0.1:8000 查看文档、演练和调试。请将密钥放在工具箱目录之外。

[开发指南](sdk/README.md) · [SDK 接口](sdk/API.md) · [投稿](sdk/PUBLISHING.md) · [平台源码](https://github.com/libra-co/danmakuhime-plugins)

校验下载包时保留原文件，在解压后的目录运行 `python3 scripts/bundle.py --check ../DanmakuHime-Plugins.zip`。
