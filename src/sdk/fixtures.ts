/** Deliberately malformed input is needed to exercise the JSON validator.
 * Keep this shape local to test code instead of widening the SDK itself. */
export interface EditableFixture {
  api?: number;
  sdk?: number;
  version: string;
  requires: string;
  permissions: string[];
  program: {
    data: Record<string, unknown>;
    rules: Record<string, unknown>[];
    panels: {
      appearance: Record<string, unknown>;
      blocks: Record<string, unknown>[];
      html?: string;
    }[];
    demo: Record<string, unknown>;
    places: Record<string, string[]>;
  };
}
export type EditFixture = (source: EditableFixture) => unknown;
