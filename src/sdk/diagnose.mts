// Portable checks for editors and CI. Never instantiate a submitted guest.
// Results deliberately omit demo text, field values and service contents.
import type { Capability, ReleaseSnapshot, VersionCheck } from "./index.js";
import { isRecord, messageOf } from "./values.mjs";
import { SDK_VERSION } from "./version.mjs";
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

type FailureCode = "MANIFEST" | "SIGNATURE" | "HOST" | "UPGRADE" | "DEMO";
export interface UpgradeReport {
  from: string;
  invalidDefaults?: boolean;
  added: Capability[];
  removed: Capability[];
  retained: string[];
  reset: string[];
  newDefaults: string[];
  schema: [number, number];
  requiresConsent: true;
}
interface Checks {
  id: string;
  version: string;
  digest: string;
  signed: boolean;
  requires: string;
  permissions: Capability[];
  guest: boolean;
  publicClient?: VersionCheck;
  upgrade?: UpgradeReport;
  demo: {
    events: number;
    checks: number;
    status: "external" | "manual" | "verified" | "failed";
  };
}
export type Diagnosis = { host: string; sdkVersion: string } & (
  | ({ ok: true; code: "OK"; message?: never } & Checks)
  | ({ ok: false; code: FailureCode; message: string } & Partial<Checks>)
);
export type DiagnoseOptions = {
  host: string;
  previous?: unknown;
  publicClient?: ReleaseSnapshot | null;
};
export async function diagnose(
  input: unknown,
  { host, previous, publicClient }: DiagnoseOptions,
): Promise<Diagnosis> {
  let code: FailureCode = "MANIFEST";
  const context = { host, sdkVersion: SDK_VERSION };
  let partial: Partial<Checks> = {};
  async function validate(source: unknown, legacy = false) {
    code = "MANIFEST";
    const pkg = legacy ? priorPackage(source) : normalize(source);
    if (isRecord(source) && Object.hasOwn(source, "publisher")) {
      code = "SIGNATURE";
      pkg.publisher = await verifyPackage(pkg, source.publisher);
    }
    return pkg;
  }
  try {
    const pkg = await validate(input);
    const result: Omit<Checks, "demo"> = {
      id: pkg.id,
      version: pkg.version,
      digest: await fingerprint(pkg),
      signed: !!pkg.publisher,
      requires: pkg.requires,
      permissions: pkg.permissions,
      guest: !!pkg.wasm,
      publicClient: publicCompatibility(pkg, publicClient),
    };
    partial = result;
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
      const diff = <T,>(a: T[], b: T[]) => a.filter((x) => !b.includes(x));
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
    const demo: Checks["demo"] = {
      events: sample?.events.length ?? 0,
      checks: sample ? countCheckedEvents(sample.events) : 0,
      status: !sample ? "external" : pkg.wasm ? "manual" : "failed",
    };
    partial.demo = demo;
    if (sample && !pkg.wasm) {
      simulate(pkg, sample);
      demo.status = "verified";
    }
    return { ...context, ...result, demo, ok: true, code: "OK" };
  } catch (error) {
    return {
      ...context,
      ...partial,
      ok: false,
      code,
      message: messageOf(error),
    };
  }
}
