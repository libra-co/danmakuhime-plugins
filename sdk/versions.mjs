// Stable plugin versions follow SemVer. The desktop host independently checks
// the application's version requirement (Rust semver VersionReq).
const num = /^(?:0|[1-9][0-9]*)$/;
export function versionParts(version) {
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
export function compare(a, b) {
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
export function upgrade(before, after) {
  if (before.id !== after.id || before.publisher?.key !== after.publisher?.key)
    throw Error("更新时插件编号和发布公钥必须一致");
  if (compare(before.version, after.version) >= 0)
    throw Error("更新需提升版本号，只改变构建信息无效");
  const prior = before.program?.data?.version || 0;
  if ((after.program?.data?.version || 0) < prior)
    throw Error("无法降低已发布的私有数据格式版本");
}
