/** Helpers shared by the browser, the command line and the runtime. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function hasKey<T extends object>(
  record: T,
  key: PropertyKey,
): key is keyof T {
  return Object.hasOwn(record, key);
}
export function parseJson(text: string): unknown {
  return JSON.parse(text);
}
export function entries<T extends object>(map: T) {
  return Object.entries(map) as [
    Extract<keyof T, string>,
    T[Extract<keyof T, string>],
  ][];
}
