/** Standalone editor contract. The CLI copies the generated declaration
 * into TypeScript starters so projects need no registry SDK or desktop. */
export type Capability =
  | "chat"
  | "support"
  | "names"
  | "notes"
  | "highlight"
  | "identity"
  | "roles"
  | "presence"
  | "lifecycle"
  | "timer"
  | "controls"
  | "storage"
  | "widgets"
  | "tasks"
  | "obs"
  | "vts"
  | "vts_hotkey"
  | "speech"
  | "reply"
  | "service"
  | "animation"
  | "source_chat"
  | "source_support"
  | "private_data"
  | "panels"
  | "service_result"
  | "social"
  | "handoff"
  | "timeline"
  | "replay"
  | "devices"
  | "audio_route"
  | "history"
  | "receipts";
export type EventKind =
  | "chat"
  | "gift"
  | "superchat"
  | "guard"
  | "enter"
  | "follow"
  | "like"
  | "share"
  | "pk"
  | "start"
  | "stop"
  | "connect"
  | "disconnect"
  | "timer"
  | "button"
  | "source_chat"
  | "source_support"
  | "service_result"
  | "devices"
  | "history"
  | "receipt";
export type Effect =
  | "note"
  | "task"
  | "handoff"
  | "highlight"
  | "scene"
  | "vts"
  | "vts_hotkey"
  | "speech"
  | "reply"
  | "service"
  | "hearts"
  | "confetti"
  | "sparkle"
  | "comet"
  | "aurora"
  | "routed_speech"
  | "marker"
  | "save_replay";
export type SettingRef = `$${string}`;
export type Field = { id: string; label: string } & (
  | { kind: "text"; default: string }
  | { kind: "number" | "money"; default: number }
  | { kind: "toggle"; default: boolean }
);
export type Widget = {
  id: string;
  title: string;
  unit: "points" | "count" | "cents" | "seconds";
  period?: "day" | "session";
  draw?: boolean;
} & (
  | { kind: "ranking" | "counter"; goal?: never }
  | { kind: "progress"; goal: SettingRef }
);
export type Platform = "bilibili" | "twitch" | "youtube";
export type Json =
  null | boolean | string | number | Json[] | { [key: string]: Json };
type KeysOfUnion<T> = T extends T ? keyof T : never;
type Exclusive<T, Whole = T> = T extends object
  ? T & { [K in Exclude<KeysOfUnion<Whole>, keyof T>]?: never }
  : never;
export type DataWrite = { key: string } & Exclusive<
  | { op: "set"; value: Exclude<Json, null> }
  | { op: "capture" | "remove" | "append" | "leaders" }
  | { op: "countdown"; value: number }
  | { op: "increment"; value: number }
>;
export interface DataSchema {
  version: number;
  /** Max UTF-8 bytes per installation, account and room, 128 to 32768. */
  quota: number;
  migrations?: {
    from: number;
    rename?: Record<string, string>;
    remove?: string[];
  }[];
}
export type Service = { id: string; label: string } & (
  | { kind: "translate"; language: SettingRef }
  | { kind: "assistant" | "custom"; language?: "" }
);
export type PanelBlock = { label: string; span?: number } & Exclusive<
  | { kind: "text" | "badge"; public?: boolean }
  | {
      kind: "value" | "bar" | "ring" | "ranking";
      metric: string;
      public?: boolean;
    }
  | { kind: "input"; rule: string; public?: false }
  | ({ kind: "button"; rule: string; public?: false } & (
      | { indicator: string; display: "countdown" | "status" }
      | { indicator?: never; display?: never }
    ))
  | { kind: "data"; key: string; public?: false }
  | { kind: "list"; key: string; actions?: ListAction[]; public?: false }
>;
export interface Panel {
  id: string;
  title: string;
  accent: string;
  columns: 1 | 2 | 3 | 4;
  blocks: PanelBlock[];
  appearance?: {
    anchor: "left" | "center" | "right";
    width: number;
    motion: "none" | "rise" | "fade" | "pulse";
  };
}
export interface Rule {
  id: string;
  on: EventKind;
  /** Requires the current desktop format. */
  platform?: Platform;
  service?: string;
  form?: boolean;
  /** Suggested seconds either side of a timeline marker. Does not export a file. */
  clip?: { before: number; after: number };
  topic?: "clip" | "question" | "request" | "thanks";
  /** For receipt events only. Match the ID of one rule that issues an action in this plugin. */
  receipt_for?: string;
  /** A history rule that accepts only explicit daily keyword summaries. */
  daily_keyword?: boolean;
  write?: DataWrite;
  when?: { key: string; equals: Json };
  disabled_when?: { key: string; equals: Json };
  equals?: string;
  role?: "moderators" | "owner";
  metric?: string;
  member_cooldown?: number;
  minimum?: SettingRef;
  add?: "begin" | "finish" | "one" | "count" | "cents" | "read" | SettingRef;
  once?: "day" | "session";
  effect?: Effect;
  text?: string;
  cooldown?: number;
  reached?: boolean;
  every?: number;
  label?: string;
  enabled?: SettingRef;
  notify?: SettingRef;
}
export interface Manifest {
  sdk: 1;
  api?: never;
  publisher?: never;
  wasm?: never;
  id: string;
  version: string;
  requires: string;
  author: string;
  name: string;
  description: string;
  permissions: Capability[];
  program: {
    fields?: Field[];
    /** Requires the current desktop format. */
    data?: DataSchema;
    panels?: Panel[];
    services?: Service[];
    widgets?: Widget[];
    /** Standard host controls only. Up to three IDs per surface. */
    places?: {
      /** Widget, panel or manual button rule IDs. */
      tasks?: string[];
      /** Widget and panel IDs for a live side panel. */
      sidebar?: string[];
      /** Widget IDs for post-show deltas. */
      summary?: string[];
      /** Button rules requiring a host-confirmed, selected message. */
      messages?: string[];
      /** Local-only input rules accepting one manually approved handoff. */
      actions?: string[];
      /** Buttons eligible for a user-assigned local keyboard shortcut. */
      shortcuts?: string[];
    };
    demo?: { events: ReplayEvent[] };
    rules: Rule[];
  };
}
export type StudioDetails = Exclusive<
  | {
      topic: "clip" | "question" | "request" | "thanks";
      reference: string;
      count: number;
      at: number;
    }
  | { reference: string; rule: string; effect: Effect; status: string }
  | {
      connected: boolean;
      scene: string;
      streaming: boolean;
      recording: boolean;
      paused: boolean;
      buffer: boolean;
      camera: boolean;
      browser: boolean;
    }
  | {
      mode?: "daily_keyword";
      checkins?: number;
      points_per_day?: number;
      points?: number;
      days: number;
      viewers: number;
      chats: number;
      returning: number;
      cents: number;
      leaders: {
        text: string;
        detail: string;
        viewer: string;
        days: number;
        chats: number;
        cents: number;
        points?: number;
      }[];
    }
>;
export interface Frame {
  details?: StudioDetails;
  event_id: string;
  room: string;
  session: string;
  time: number;
  kind: EventKind;
  content: string;
  cents: number;
  count: number;
  recovered: boolean;
  platform?: Platform;
  /** Opaque identifier scoped to the current plugin. */
  source?: string;
  service?: string;
  input?: string;
  viewer?: string;
  name?: string;
  role?: "owner" | "moderator" | "viewer";
  level?: number;
  medal_level?: number;
}
export interface SelectorInput {
  event: Frame;
  data?: Record<string, Json>;
  settings: Record<string, string | boolean | number>;
}
/** Legacy rule guests may select rule IDs, never arbitrary commands or destinations. */
export type SelectorOutput =
  | string[]
  | {
      /** Mutations are proposals, validated and committed by the host. */
      rules: string[];
      data?: { put?: Record<string, Json>; remove?: string[] };
    };
/** Synthetic replay data. Room, session, clock and name come from the host. */
export type ListAction = "first" | "up" | "down" | "remove" | "undo";
/** Lab controls do not become guest events or change real account permissions. */
export type LabEvent = { after?: number } & (
  | {
      kind: "scope";
      account: string;
      room: string;
      session: string;
      seed?: { version: number; values: Record<string, Json> };
    }
  | ({ kind: "access" } & (
      | { grants: Capability[]; sources?: string[] }
      | { grants?: Capability[]; sources: string[] }
    ))
  | { kind: "restart" }
  | ({ kind: "list"; panel: string; block: number } & (
      | { op: "undo"; row?: number }
      | { op: Exclude<ListAction, "undo">; row: number }
    ))
);
/** Optional postconditions in synthetic rule fixtures. They never reach a guest. */
export type ReplayCheck = {
  data?: Record<string, Json>;
  absent?: string[];
  metrics?: Record<string, number>;
  connected?: boolean;
  enabled?: boolean;
  reason?:
    | "list"
    | "scope"
    | "access"
    | "restart"
    | "permission"
    | "duplicate"
    | "offline"
    | "recovered"
    | "source"
    | "applied"
    | "ignored";
  applied?: string[];
};
export type ReplayEvent = { expect?: ReplayCheck } & Exclusive<
  | LabEvent
  | (Pick<Frame, "kind"> &
      Partial<
        Pick<
          Frame,
          | "event_id"
          | "content"
          | "count"
          | "cents"
          | "recovered"
          | "viewer"
          | "role"
          | "platform"
          | "source"
          | "input"
          | "details"
          | "service"
        >
      > & {
        /** Seconds since the rehearsal began, max 86400. */
        after?: number;
      })
>;
/** Desktop 0.5.2 reads both. Older desktop editors require an array. */
export type ReplayInput = Scenario | ReplayEvent[];
export interface Scenario {
  /** Legacy module setting. */
  setting?: string;
  trace?: boolean;
  /** A missing required permission pauses this simulated instance. */
  grants?: Capability[];
  settings?: SelectorInput["settings"];
  /** Provide 1 to 50 events in chronological order. */
  events: ReplayEvent[];
}

/** Normalized artifacts. Hosts verify the publisher separately from the payload. */
export interface Publisher {
  key: string;
  signature: string;
}
type PackageMetadata = Omit<Manifest, "api" | "sdk" | "publisher" | "wasm">;
export interface LegacyManifest extends Omit<PackageMetadata, "program"> {
  api: 1;
  program?: never;
}
export type Program = Manifest["program"];
/** Transport metadata is distinct from the source SDK major. */
export type RuleManifest = PackageMetadata & { api: 2 | 3 };
export type PluginSource = (RuleManifest | LegacyManifest) & {
  wasm?: string;
  publisher?: Publisher;
};
export type PluginPackage = PluginSource & { wasm: string };
export type SignedPackage = PluginPackage & { publisher: Publisher };
export type CompatibilityTarget = { requires: string } & (
  { sdk: 1; api?: never } | { api: number; sdk?: never }
);
export type ReleaseSnapshot = {
  version: string;
  checked: string;
  release?: string;
};
export type VersionCheck = Pick<ReleaseSnapshot, "version" | "checked"> & {
  compatible: boolean;
};
export type Settings = SelectorInput["settings"];
export type DocumentData = Record<string, Json>;
export type Mutation = NonNullable<Exclude<SelectorOutput, string[]>["data"]>;
export type ButtonState = {
  label: string;
  indicator?: string;
  until?: number;
  remaining?: number;
};
export type ReceiptStatus =
  | "completed"
  | "cancelled"
  | "ignored"
  | "queued"
  | "accepted"
  | "failed"
  | "expired"
  | "cooldown"
  | "overflow"
  | "conflict"
  | "quiet"
  | "empty"
  | "submitted";
