import type { CommandName } from "../commands/list";
import type { KeyStyle } from "../commands/keys";

/* What a person set up for themselves: keys, panels and how the view behaves. It stays on this computer. */

export type PanelId = "library" | "joints" | "tools" | "time";
export type Edge = "left" | "right" | "low";
export interface Layout {
  readonly left: readonly PanelId[];
  readonly right: readonly PanelId[];
  readonly low: readonly PanelId[];
  /** How wide or tall each edge is, in pixels. */
  readonly size: Readonly<Record<Edge, number>>;
  /** How much of its edge a panel takes, compared with the others there. */
  readonly share?: Readonly<Partial<Record<PanelId, number>>>;
  /** The tool that was open here last. */
  readonly tool?: string;
}
export interface Settings {
  /** Hides what a beginner does not need. */
  readonly simple: boolean;
  readonly keyStyle: KeyStyle;
  /** Keys a person gave to commands. An empty list takes the key away. */
  readonly keys: Readonly<Partial<Record<CommandName, readonly string[]>>>;
  readonly workspace: string;
  /** Workspaces that were changed, and those a person made. */
  readonly layouts: Readonly<Record<string, Layout>>;
  readonly own: readonly string[];
  /** What the camera goes along with. */
  readonly follow: "body" | "joint" | "nothing";
  readonly space: "own" | "world";
  readonly snap: boolean;
  readonly turnStep: number;
  readonly moveStep: number;
  readonly fps: number;
  /** Hears the sound while the timeline is dragged. */
  readonly scrub: boolean;
}
const FRESH: Settings = {
  simple: true, keyStyle: "standard", keys: {}, workspace: "Browse", layouts: {}, own: [], follow: "body", space: "own", snap: false, turnStep: 15, moveStep: 5, fps: 30, scrub: true,
};
const PLACE = "limber.settings";

let now: Settings = FRESH;
let first = true;
try {
  const kept = localStorage.getItem(PLACE);
  if (kept) { now = { ...FRESH, ...(JSON.parse(kept) as Partial<Settings>) }; first = false; }
} catch { /* Without storage it starts fresh every time. */ }

const told = new Set<(was: Settings) => void>();
export const settings = (): Settings => now;
/** Nobody has changed a setting on this computer yet. */
export const neverSet = (): boolean => first;
export function set(change: Partial<Settings>): void {
  const was = now;
  now = { ...now, ...change };
  first = false;
  try { localStorage.setItem(PLACE, JSON.stringify(now)); } catch { /* It works until the window closes. */ }
  for (const fn of told) fn(was);
}
export const onSettings = (fn: (was: Settings) => void): void => { told.add(fn); };
