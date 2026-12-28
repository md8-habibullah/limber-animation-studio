import { alike } from "./fields";
import { type CommandName, infoOf, NAMES } from "./list";
import { finds } from "./words";

/* Which key runs which command, and which commands fit what someone types. Both read the list. */

export interface Pressed {
  readonly key: string;
  /** The place on the keyboard, for keys that write different things. */
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

export const KEY_STYLES = ["standard", "blender"] as const;
export type KeyStyle = (typeof KEY_STYLES)[number];
/** Where Blender's keys differ from the list. */
const BLENDER: Partial<Record<CommandName, readonly string[]>> = {
  move_limbs: ["G"], turn_joints: ["R"], size_thing: ["S"], key_joint: ["I"], key_pose: ["Shift+I"], delete_key: ["Delete", "Alt+I"],
  rest_place: ["Alt+G"], rest_turn: ["Alt+R"], look_at_it: ["Numpad.", "F"], look_at_all: ["Shift+F", "Shift+C"], view_front: ["Numpad1", "1"], view_side: ["Numpad3", "3"], view_top: ["Numpad7", "2"],
  play_from: ["Ctrl+Home"], play_to: ["Ctrl+End"], play_all: ["Alt+P"], snap: ["Shift+Tab"], pick_all: ["A", "Ctrl+A"], four_views: ["4", "Ctrl+Alt+Q"], only_view: ["Ctrl+Shift+F", "Ctrl+Space"],
  joint_up: ["PageUp", "["], joint_down: ["PageDown", "]"], toward_before: ["Shift+["], toward_after: ["Shift+]"], cut_strip: ["C", "K"],
};
let style: KeyStyle = "standard";
let own: Readonly<Partial<Record<CommandName, readonly string[]>>> = {};
/** Every key with its command, for the style and the keys that were chosen. */
let byKey = new Map<string, CommandName>();
/** The keys of a command as things are set up. */
export const keysOf = (name: CommandName, in_ = style, mine = own): readonly string[] => mine[name] ?? (in_ === "blender" ? BLENDER[name] : undefined) ?? infoOf(name).keys ?? [];
export function useKeys(to: KeyStyle, mine: typeof own = {}): void {
  style = to;
  own = mine;
  byKey = new Map(NAMES.flatMap((n) => keysOf(n).map((k) => [k, n] as const)).reverse());
}
useKeys("standard");
export const keyStyle = (): KeyStyle => style;
/** Commands that share a key, which can only run one of them. */
export function clashes(): ReadonlyMap<string, readonly CommandName[]> {
  const all = new Map<string, CommandName[]>();
  for (const n of NAMES) for (const k of keysOf(n)) all.set(k, [...(all.get(k) ?? []), n]);
  return new Map([...all].filter(([, names]) => names.length > 1));
}

/** A key as it is written on a keyboard. */
export const keyText = (key: string): string => key.replace("ArrowLeft", "←").replace("ArrowRight", "→").replace("ArrowUp", "↑").replace("ArrowDown", "↓").replace("Escape", "Esc").replace("PageUp", "Page up").replace("PageDown", "Page down").replace("Numpad", "Number pad ");
/** The first key of a command as it is written on a keyboard, or null. */
export const keyOf = (name: CommandName): string | null => { const key = keysOf(name)[0]; return key ? keyText(key) : null; };

const letter = (key: string) => /^\p{L}$/u.test(key);
/** What was pressed, the way the list writes it, the most exact first. The Command key of a Mac counts as Ctrl. */
export function pressedOf(e: Pressed): string[] {
  const ctrl = e.ctrlKey || e.metaKey;
  // On many keyboards this pair writes signs such as @, and is no command.
  if (e.altKey && ctrl && e.key.length === 1 && !letter(e.key)) return [];
  const digit = /^Digit(\d)$/.exec(e.code ?? "")?.[1];
  // Alt changes what a letter key writes on a Mac, and Shift what a digit writes.
  const key = e.key === " " ? "Space" : e.altKey && /^Key[A-Z]$/.test(e.code ?? "") ? e.code!.slice(3) : e.shiftKey && digit ? digit : letter(e.key) ? e.key.toUpperCase() : e.key;
  // A sign such as ? is typed with Shift on some keyboards and without it on others.
  const shift = e.shiftKey && (key.length > 1 || letter(key) || Boolean(digit));
  const held = `${ctrl ? "Ctrl+" : ""}${e.altKey ? "Alt+" : ""}${shift ? "Shift+" : ""}`;
  const pad = /^Numpad(\d|Decimal)$/.exec(e.code ?? "")?.[1];
  const names = [...(pad ? [`${held}Numpad${pad === "Decimal" ? "." : pad}`] : []), `${held}${key}`];
  // What Shift makes of another key, such as { from [, counts as that key with Shift.
  if (/^Numpad(Add|Subtract)$/.test(e.code ?? "")) names.push(`${held}${key === "+" ? "=" : "-"}`);
  const plain = { "{": "[", "}": "]", "+": "=", "_": "-", "<": ",", ">": "." }[key];
  if (e.shiftKey && plain) names.push(`${held}Shift+${plain}`, `${held}${plain}`);
  return names;
}
/** The command a key press stands for, or null. */
export function commandOf(e: Pressed): CommandName | null {
  for (const key of pressedOf(e)) { const name = byKey.get(key); if (name) return name; }
  return null;
}

/** The keys as a person looks for them. */
export const KEY_GROUPS: readonly (readonly [title: string, commands: readonly CommandName[]])[] = [
  ["Everywhere", ["search_commands", "undo", "redo", "show_keys", "open_manual", "preferences"]],
  ["Files", ["new_animation", "import_files", "save", "export", "save_project", "open_project"]],
  ["Time", ["play", "frame_back", "frame_on", "ten_back", "ten_on", "first_frame", "last_frame", "key_before", "key_after", "play_from", "play_to", "play_all", "mute"]],
  ["Posing", ["turn_joints", "move_limbs", "size_thing", "axis_x", "axis_y", "axis_z", "copy_pose", "paste_pose", "paste_flipped", "rest_place", "rest_turn", "snap", "own_or_world"]],
  ["Keys on the timeline", ["key_joint", "key_pose", "delete_key", "toward_before", "toward_after", "cut_strip"]],
  ["Picking", ["pick_box", "pick_all", "joint_up", "joint_down", "other_side", "let_go"]],
  ["Looking", ["view_front", "view_side", "view_top", "look_at_it", "look_at_all", "four_views", "silhouette", "ghosts", "trails"]],
  ["Panels", ["space_1", "space_2", "space_3", "space_4", "only_view", "time_keys", "time_curves", "time_strips", "time_closer", "time_farther", "time_fit"]],
];

/** How well a text fits what was typed: every word, or one that means the same, has to be in it. 0 does not fit, and more is better. */
export function fits(typed: string, name: string, more = ""): number {
  const asked = typed.toLowerCase().split(/[\s_]+/).filter(Boolean);
  if (!asked.length) return 1;
  const [first, rest] = [name.toLowerCase(), more.toLowerCase()];
  if (alike(typed, name)) return 100;
  let sum = 0;
  for (const word of asked) {
    const at = first.indexOf(word);
    if (at === 0) sum += 9;
    else if (at > 0) sum += /[\s_]/.test(first[at - 1]!) ? 6 : 3;
    else if (finds(word, first)) sum += 2;
    else if (rest.includes(word)) sum += 1;
    else if (finds(word, rest)) sum += 0.5;
    else return 0;
  }
  return sum / asked.length;
}
