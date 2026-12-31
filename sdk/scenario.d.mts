import type { Scenario, ReplayEvent } from "./index.js";
export function countCheckedEvents(events: readonly ReplayEvent[]): number;
export function asScenario(input: unknown): Scenario;
export function desktopProject(input: unknown): Scenario;
export function desktopEvents(input: unknown): {
  events: ReplayEvent[];
  hasOptions: boolean;
};
export function minimumDesktop(
  pkg: { api: number; requires: string } | null,
  input: unknown,
  project?: boolean,
): string | null;
