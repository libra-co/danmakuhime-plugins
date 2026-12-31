/** Output of an isolated rehearsal. Nothing here has been sent to a real room. */
import type {
  ButtonState,
  DocumentData,
  Effect,
  ListAction,
  Panel,
  PanelBlock,
  PluginPackage,
  ReplayCheck,
  ReplayEvent,
  Scenario,
  SelectorInput,
  Widget,
} from "./index.js";

export interface PreviewEffect {
  rule: string;
  effect: Effect;
  text: string;
}
export interface Participant {
  account: string;
  room: string;
  session: string;
}
export interface TraceStep extends Partial<Participant> {
  index: number;
  kind: ReplayEvent["kind"];
  applied: string[];
  skipped: { reason: string; rule?: string }[];
  selected?: string[];
  connected?: boolean;
  enabled?: boolean;
  reason?: ReplayCheck["reason"];
  saved?: boolean;
  effectStart?: number;
}
type Score = { value: number; name: string };
export interface DisplayBlock extends ButtonState {
  kind: PanelBlock["kind"];
  span: number;
  public?: boolean;
  rule?: string;
  text?: string;
  receipt?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  undo?: boolean;
  rows?: { text: string; detail: string }[];
  actions?: ListAction[];
  value?: number;
  goal?: number;
  unit?: Widget["unit"];
  top?: Score[];
}
export type DisplayPanel = Pick<Panel, "columns" | "accent" | "appearance"> & {
  blocks: DisplayBlock[];
};
export interface DisplayCard {
  id: string;
  title: string;
  kind: Widget["kind"] | "panel";
  value: number;
  unit: Widget["unit"];
  period?: string;
  draw?: boolean;
  drawn?: number;
  winners?: Score[];
  delta: number;
  goal: number;
  top: Score[];
  panel?: DisplayPanel | null;
  overlay?: DisplayPanel | null;
  intervals: { start: number; end: number; key: string; name: string }[] | null;
}
export interface Measurement {
  index: number;
  kind: number;
  cents: number;
  body: string;
  expected: string | null;
  generation: number;
}
export interface ReplayResult {
  cards: DisplayCard[];
  effects: PreviewEffect[];
  data?: DocumentData;
  trace?: TraceStep[];
  scopes?: (Participant & {
    metrics: { id: string; value: number; delta: number }[];
  })[];
  measurements?: Measurement[];
}
export type TracedResult = ReplayResult & { trace: TraceStep[] };
export interface PlaybackOptions {
  trace?: boolean;
  delivery?: boolean;
  allowWasm?: boolean;
  measure?: boolean;
}
export interface SimulationOptions extends Pick<
  PlaybackOptions,
  "trace" | "delivery"
> {
  select?: (frame: SelectorInput, index: number) => unknown;
  reset?: () => void;
}
export interface WorkerJob extends Required<
  Omit<PlaybackOptions, "allowWasm">
> {
  pkg: PluginPackage;
  scenario: Scenario;
}
export type WorkerReply =
  { ok: true; result: ReplayResult } | { ok: false; error: string };
