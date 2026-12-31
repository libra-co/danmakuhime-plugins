// Shared SemVer comparisons for packages, catalogues, browser and CLI.
import type {
  CompatibilityTarget,
  ReleaseSnapshot,
  PluginSource,
} from "./index.js";
import { DESKTOP_FORMAT, SDK_MAJOR } from "./version.mjs";
type VersionedPlugin = Pick<
  PluginSource,
  "id" | "publisher" | "version" | "program"
>;
type Comparator = {
  op: string;
  digits: bigint[];
  prerelease?: string[];
  min: string;
};
const num = /^(?:0|[1-9][0-9]*)$/;
export function versionParts(version: string) {
  const [base, ...build] = String(version).split("+");
  const [head, ...rest] = base.split("-");
  const core = head.split("."),
    prerelease = rest.length ? rest.join("-").split(".") : [];
  const tags = [...prerelease, ...build.flatMap((s) => s.split("."))];
  if (
    typeof version !== "string" ||
    version.length > 60 ||
    build.length > 1 ||
    core.length !== 3 ||
    !core.every((v) => num.test(v) && BigInt(v) <= 18446744073709551615n) ||
    !tags.every((t) => /^[0-9A-Za-z-]+$/.test(t)) ||
    prerelease.some((t) => /^0[0-9]+$/.test(t))
  )
    throw Error("版本号须符合 SemVer，例如 1.2.0 或 1.2.0-beta.1");
  return { core: core.map((s) => BigInt(s)), prerelease };
}
export function compare(a: string, b: string) {
  const x = versionParts(a),
    y = versionParts(b);
  for (let i = 0; i < 3; i++)
    if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
  const p = x.prerelease,
    q = y.prerelease;
  if (!p.length || !q.length) return Number(!p.length) - Number(!q.length);
  for (let i = 0; i < Math.min(p.length, q.length); i++) {
    if (p[i] === q[i]) continue;
    if (num.test(p[i]) && num.test(q[i]))
      return BigInt(p[i]) < BigInt(q[i]) ? -1 : 1;
    if (num.test(p[i]) !== num.test(q[i])) return num.test(p[i]) ? -1 : 1;
    return p[i] < q[i] ? -1 : 1;
  }
  return Math.sign(p.length - q.length);
}
export function upgrade(before: VersionedPlugin, after: VersionedPlugin) {
  if (before.id !== after.id || before.publisher?.key !== after.publisher?.key)
    throw Error("更新时插件编号和发布公钥必须一致");
  if (compare(before.version, after.version) >= 0)
    throw Error("更新需提升版本号，只改变构建信息无效");
  const prior = before.program?.data?.version || 0;
  if ((after.program?.data?.version || 0) < prior)
    throw Error("无法降低已发布的私有数据格式版本");
}

// The public tools accept a portable subset of Rust VersionReq. A comma is
// mandatory between comparators. X and * are ordinary wildcard components.
export function hostRange(range: string): Comparator[] {
  function bad(): never {
    throw Error("应用版本范围无效。请用英文逗号分隔，例如 >=0.5.1, <0.6.0");
  }
  if (
    typeof range !== "string" ||
    range.length > 120 ||
    /[^\x20-\x7e]/.test(range)
  )
    bad();
  const groups = range.split(",");
  if (groups.length > 32) bad();
  return groups.map((raw) => {
    const text = raw.trim();
    if (/^(?:x|X|\*)$/.test(text) && groups.length === 1)
      return { op: "*", digits: [], min: "0.0.0" };
    const parsed =
      /^(>=|<=|>|<|=|\^|~)? *([0-9]+(?:\.(?:[0-9]+|[xX*])){0,2})([-+][0-9A-Za-z.+-]+)?$/.exec(
        text,
      );
    if (!parsed) bad();
    const [, operator, base, tag = ""] = parsed;
    const digits = base.split(".");
    const pos = digits.findIndex((d) => /^[xX*]$/.test(d));
    if (pos >= 0) {
      if (tag || digits.slice(pos).some((d) => !/^[xX*]$/.test(d))) bad();
      digits.splice(pos);
    }
    if (tag && digits.length !== 3) bad();
    const min =
      [...digits, ...Array(3 - digits.length).fill("0")].join(".") + tag;
    try {
      const { core, prerelease } = versionParts(min);
      return {
        op: operator || (pos >= 0 ? "=" : "^"),
        digits: core.slice(0, digits.length),
        prerelease,
        min,
      };
    } catch {
      bad();
    }
  });
}
export function supportsPackage(pkg: CompatibilityTarget, version: string) {
  const source = Object.hasOwn(pkg, "sdk");
  if (source && (pkg.sdk !== SDK_MAJOR || Object.hasOwn(pkg, "api")))
    return false;
  const format = source ? DESKTOP_FORMAT : pkg.api;
  return (
    (format === 1 || format === 2 || format === DESKTOP_FORMAT) &&
    compare(version, format === DESKTOP_FORMAT ? "0.5.1" : "0.5.0") >= 0 &&
    supportsHost(pkg.requires, version)
  );
}
// Informational only. The recorded public release is independent of the
// chosen test host, and an absent snapshot must not block offline testing.
export function publicCompatibility(
  pkg: CompatibilityTarget,
  snapshot?: ReleaseSnapshot | null,
) {
  if (!snapshot?.version || !snapshot.checked) return;
  const { version, checked } = snapshot;
  try {
    return { version, checked, compatible: supportsPackage(pkg, version) };
  } catch {
    return;
  }
}
export function supportsHost(range: string, version: string) {
  const target = versionParts(version);
  const clauses = hostRange(range);
  const starts = (digits: bigint[]) =>
    digits.every((d, i) => target.core[i] === d);
  if (
    target.prerelease.length &&
    !clauses.some((c) => c.prerelease?.length && starts(c.digits))
  )
    return false;
  return clauses.every(({ op, digits, min }) => {
    if (op === "*") return true;
    const delta = compare(version, min);
    const same =
      digits.length === 3
        ? delta === 0
        : starts(digits) && !target.prerelease.length;
    const less = delta < 0 && (digits.length === 3 || !starts(digits));
    const greater = delta > 0 && (digits.length === 3 || !starts(digits));
    switch (op) {
      case "=":
        return same;
      case "<":
        return less;
      case "<=":
        return same || less;
      case ">":
        return greater;
      case ">=":
        return same || greater;
      case "~":
        return (
          starts(digits.slice(0, 2)) &&
          (digits.length === 3 ? delta >= 0 : !target.prerelease.length)
        );
      case "^": {
        const first = digits.findIndex((d) => d !== 0n);
        return (
          (digits.length < 3 ? starts(digits) || delta > 0 : delta >= 0) &&
          starts(first === -1 ? digits : digits.slice(0, first + 1))
        );
      }
      default:
        return false;
    }
  });
}
