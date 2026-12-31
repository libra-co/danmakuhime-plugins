// Portable checks for editors and CI. Never instantiate a submitted guest.
// Results deliberately omit demo text, field values and service contents.
import { normalize, priorPackage } from "./contract.mjs";
import {
  publicCompatibility,
  upgrade,
  supportsPackage,
  versionParts,
} from "./versions.mjs";
import { verifyPackage, fingerprint } from "./catalog.mjs";
import { simulate } from "./replay.mjs";
import { countCheckedEvents } from "./scenario.mjs";

export async function diagnose(input, { host, previous, publicClient } = {}) {
  let code = "MANIFEST";
  const result = { ok: false, host };
  async function validate(source, legacy = false) {
    code = "MANIFEST";
    const pkg = legacy ? priorPackage(source) : normalize(source);
    if (Object.hasOwn(source, "publisher")) {
      code = "SIGNATURE";
      await verifyPackage(pkg, source.publisher);
      pkg.publisher = {
        key: source.publisher.key,
        signature: source.publisher.signature,
      };
    }
    return pkg;
  }
  try {
    const pkg = await validate(input);
    result.id = pkg.id;
    result.version = pkg.version;
    result.digest = await fingerprint(pkg);
    result.signed = !!pkg.publisher;
    result.requires = pkg.requires;
    result.permissions = pkg.permissions;
    result.guest = !!pkg.wasm;
    const published = publicCompatibility(pkg, publicClient);
    if (published) result.publicClient = published;
    code = "HOST";
    versionParts(host);
    if (!supportsPackage(pkg, host))
      throw Error("不支持指定的弹幕姬版本，请核对 requires 和 API。");
    if (previous !== undefined) {
      const old = await validate(previous, true);
      let invalidDefaults = false;
      try {
        normalize(previous);
      } catch {
        invalidDefaults = true;
      }
      code = "UPGRADE";
      if (old.publisher) upgrade(old, pkg);
      else upgrade(old, { ...pkg, publisher: undefined });
      const diff = (a, b) => a.filter((x) => !b.includes(x));
      const fields = pkg.program?.fields ?? [],
        prior = old.program?.fields ?? [];
      const canReuse =
        !invalidDefaults &&
        (!!old.publisher ||
          (JSON.stringify(old.program) === JSON.stringify(pkg.program) &&
            old.wasm === pkg.wasm));
      const retained = prior
        .filter(
          (f) =>
            canReuse && fields.some((n) => n.id === f.id && n.kind === f.kind),
        )
        .map((f) => f.id);
      result.upgrade = {
        from: old.version,
        ...(invalidDefaults ? { invalidDefaults: true } : {}),
        added: diff(pkg.permissions, old.permissions),
        removed: diff(old.permissions, pkg.permissions),
        retained,
        reset: diff(
          prior.map((f) => f.id),
          retained,
        ),
        newDefaults: diff(
          fields.map((f) => f.id),
          retained,
        ),
        schema: [
          old.program?.data?.version ?? 0,
          pkg.program?.data?.version ?? 0,
        ],
        requiresConsent: true,
      };
    }
    code = "DEMO";
    const sample = pkg.program?.demo;
    result.demo = {
      events: sample?.events.length ?? 0,
      checks: sample ? countCheckedEvents(sample.events) : 0,
      status: !sample ? "external" : pkg.wasm ? "manual" : "failed",
    };
    if (sample && !pkg.wasm) {
      simulate(pkg, sample);
      result.demo.status = "verified";
    }
    return { ...result, ok: true, code: "OK" };
  } catch (error) {
    return { ...result, code, message: error.message };
  }
}
