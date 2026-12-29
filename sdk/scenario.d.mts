import type { Scenario, ReplayEvent } from "./index";
export function asScenario(input: unknown): Scenario;
export function desktopProject(input: unknown): Scenario;
export function desktopEvents(input: unknown): {
  events: ReplayEvent[];
  hasOptions: boolean;
};
