import { isRecord } from "./values.mjs";

/** One public product version, independent of immutable on-disk formats. */
export const SDK_VERSION = "1.0.0";
export const SDK_MAJOR = 1;
export const DESKTOP_FORMAT = 3;

export class ManifestError extends Error {}

export function assertArtifact(
  value: unknown,
): asserts value is Record<string, unknown> {
  if (
    !isRecord(value) ||
    !Object.hasOwn(value, "api") ||
    Object.hasOwn(value, "sdk")
  )
    throw new ManifestError(
      "请选择已打包的 .dhplugin。源清单请用 build 或 pack 生成安装包。",
    );
}

/** Only an unsigned authoring manifest can opt in to the SDK surface.
 * Never guess which contract a mixed or signed envelope intended to use. */
export function toWire(input: unknown): Record<string, unknown> {
  if (!isRecord(input)) throw new ManifestError("请提供有效的插件清单对象");
  if (!Object.hasOwn(input, "sdk")) return input;
  if (input.sdk !== SDK_MAJOR)
    throw new ManifestError("不支持该 SDK 版本，清单请使用 sdk: 1");
  if (
    Object.hasOwn(input, "api") ||
    Object.hasOwn(input, "publisher") ||
    Object.hasOwn(input, "wasm")
  )
    throw new ManifestError(
      "SDK 源清单不可同时声明 api、签名或内嵌模块。请使用 pack 或 build 生成安装包。",
    );
  const { sdk: _sourceVersion, ...fields } = input;
  return { ...fields, api: DESKTOP_FORMAT };
}
