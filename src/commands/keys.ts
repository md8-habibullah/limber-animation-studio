import { alike } from "./fields";
import { type CommandName, infoOf, NAMES } from "./list";
import { finds } from "./words";

/* Which key runs which command, and which commands fit what someone types. Both read the list. */

export interface Pressed {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

const letter = (key: string) => /^\p{L}$/u.test(key);
const BY_KEY = new Map(NAMES.flatMap((n) => (infoOf(n).keys ?? []).map((k) => [k, n] as const)));

/** The command a key press stands for, or null. The Command key of a Mac counts as Ctrl. */
export function commandOf(e: Pressed): CommandName | null {
  if (e.altKey) return null;
  const key = e.key === " " ? "Space" : letter(e.key) ? e.key.toUpperCase() : e.key;
  // A sign such as ? is typed with Shift on some keyboards and without it on others.
  const shift = e.shiftKey && (key.length > 1 || letter(key));
  return BY_KEY.get(`${e.ctrlKey || e.metaKey ? "Ctrl+" : ""}${shift ? "Shift+" : ""}${key}`) ?? null;
}

/** The keys as a person looks for them. */
export const KEY_GROUPS: readonly (readonly [title: string, commands: readonly CommandName[]])[] = [
  ["Everywhere", ["search_commands", "undo", "redo", "show_keys", "open_manual"]],
  ["Files", ["import_files", "save", "export", "open_project"]],
  ["Time", ["play", "frame_back", "frame_on", "ten_back", "ten_on", "first_frame", "last_frame", "key_before", "key_after"]],
  ["Posing", ["turn_joints", "move_limbs", "key_joint", "delete_key", "copy_pose", "paste_pose", "paste_flipped", "let_go"]],
  ["Looking", ["view_front", "view_side", "view_top", "look_at_it"]],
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
