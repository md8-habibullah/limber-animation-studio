import { type CommandName, infoOf, NAMES } from "../commands/list";
import { partLabel } from "../core/match";
import { commandOf, fits, KEY_GROUPS, keyOf, keysOf, keyText } from "../commands/keys";
import { characters } from "./characters";
import type { Desk } from "./desk";
import { h, showBox } from "./dom";
import type { Studio } from "./studio";

/** What a button's hint says, with the key that does the same. */
export const tip = (name: CommandName, text: string = infoOf(name).about): string => { const key = keyOf(name); return key ? `${text} (${key})` : text; };

export const keyCaps = (key: string) => h("span", { class: "keycaps" }, ...keyText(key).split(/(?<=.)\+(?=.)/).map((k) => h("kbd", {}, k)));

/** These answer while someone types too, since the browser would do something of its own with them. */
const ALWAYS: readonly CommandName[] = ["search_commands", "save", "import_files", "export", "save_project", "open_project", "open_manual", "preferences"];
/** These are about the body on the stage, which a comic page covers. */
const ON_STAGE: readonly CommandName[] = ["copy_pose", "paste_pose", "paste_flipped", "delete_key"];

export function listenForKeys(desk: Desk, app: HTMLElement): void {
  let paste = 0;
  /** Pastes what still waits, before anything else happens. A quick hand has moved on by then. */
  const pasteNow = () => { if (!paste) return; clearTimeout(paste); paste = 0; desk.press("paste_pose"); };
  // Space works a button that was reached with Tab. After a click with the mouse it plays, as anywhere else.
  let tabbed = false;
  addEventListener("pointerdown", () => { tabbed = false; pasteNow(); }, true);
  addEventListener("keydown", (e) => {
    if (!["Control", "Meta", "Shift", "Alt"].includes(e.key)) pasteNow();
    if (e.key === "Tab") tabbed = true;
    if (e.defaultPrevented) return;
    const name = commandOf(e);
    if (!name) return;
    const on = e.target instanceof Element ? e.target : document.body;
    const typing = Boolean(on.closest("input:not([type=checkbox]):not([type=range]), select, textarea"));
    if (typing && !ALWAYS.includes(name)) return;
    // A slider, and a button reached with Tab, keep the keys that work them.
    if (on.matches("input[type=range]") && /^(Arrow|Home|End)/.test(e.key)) return;
    if (e.key === " " && tabbed && on.matches("button, summary, a, input")) return;
    // Escape closes an open menu first, and only then lets go of the joint.
    if (name === "let_go" && document.querySelector(":popover-open")) return;
    if (ON_STAGE.includes(name) && app.classList.contains("paging")) return;
    if (name === "copy_pose" && getSelection()?.toString()) return;
    if (name === "paste_pose") {
      // Copied files come in through the same key. The browser says in a moment whether there are any.
      paste = window.setTimeout(pasteNow, 120);
      return;
    }
    e.preventDefault();
    if (e.repeat && infoOf(name).effect !== "looks" && name !== "undo" && name !== "redo") return;
    desk.press(name);
  });
  addEventListener("paste", (e) => { if (e.clipboardData?.files.length) { clearTimeout(paste); paste = 0; } }, true);
}

/** All keys in one box. */
export function showKeys(): void {
  const line = (what: string, ...keys: Node[]) => h("li", {}, h("span", {}, what), h("span", { class: "keys" }, ...keys));
  const word = (text: string) => h("span", { class: "quiet" }, text);
  const group = (title: string, ...lines: Node[]) => h("section", {}, h("h3", {}, title), h("ul", {}, ...lines));
  if (document.querySelector("dialog[open]")) return;
  const box: HTMLDialogElement = showBox({ class: "box key-list", "aria-label": "Keys", onclick: (e: Event) => { if (e.target === box) box.close(); } },
    h("h2", {}, "Keys"),
    h("div", { class: "key-groups" },
      ...KEY_GROUPS.map(([title, names]) => group(title, ...names.map((n) => line(infoOf(n).title, ...keysOf(n).flatMap((k, i) => [...(i ? [word("or")] : []), keyCaps(k)]))))),
      group("Mouse", line("Pick a joint", word("click its dot")), line("Turn or move it", word("drag a ring or an arrow")), line("Turn the view", word("drag beside the character")), line("Move the view", word("drag with the right button")), line("Closer, farther", word("wheel"))),
      group("Steering in Direct", line("Walk", ...["W", "A", "S", "D"].map(keyCaps)), line("Run", word("hold"), keyCaps("Shift")), line("Moves", keyCaps("1"), word("to"), keyCaps("5")), line("Record, let go", keyCaps("R"), keyCaps("Escape")))),
    h("div", { class: "buttons end" }, h("button", { class: "primary", autofocus: true, onclick: () => box.close() }, "Done")));
}

interface Find { readonly name: string; readonly about: string; readonly more: string; readonly key?: string; readonly run: () => void }

/** Finds any command, animation or character by a few letters of its name. */
export function searchAll(desk: Desk, studio: Studio, opensTab: (name: CommandName) => string | null): void {
  if (document.querySelector("dialog[open]")) return;
  const commands = NAMES.flatMap((name): Find[] => {
    const info = infoOf(name);
    const tab = opensTab(name);
    if (name === "search_commands" || (!info.quick && !tab)) return [];
    return [{ name: info.title, about: info.quick ? "" : `opens ${tab}`, more: `${info.about} ${tab ?? ""}`, ...(keysOf(name).length && { key: keysOf(name)[0]! }), run: () => desk.press(name) }];
  });
  const clips = studio.library.index.clips.map((c): Find => ({ name: c.name, about: "animation", more: `${c.id} ${c.category} library`, run: () => void studio.attempt(() => { studio.openClip(c.id); studio.setPlaying(true); }) }));
  const mine = studio.saved.map((s): Find => ({ name: s.motion.name, about: "my animation", more: "mine saved", run: () => void studio.attempt(() => studio.openSaved(s)) }));
  const label = new Map([...studio.body.pairs()].map(([part, bone]) => [bone, partLabel(part)]));
  const joints = studio.rig.bones.flatMap((b, i): Find[] => (/leaf|_end$/i.test(b.name) ? [] : [{ name: (label.get(i) ?? b.name).replace(/^./, (c) => c.toUpperCase()), about: "joint", more: `${b.name.replace(/_/g, " ")} pick bone`, run: () => studio.select(i) }]));
  let all = [...commands, ...joints, ...mine, ...clips];

  let found: readonly Find[] = [];
  let at = 0;
  const rows = h("ul", { class: "finds", role: "listbox", id: "finds", "aria-label": "What was found" });
  const input = h("input", { type: "search", class: "find", placeholder: "Type what you want to do", role: "combobox", "aria-controls": "finds", "aria-expanded": "true", "aria-label": "Find a command, an animation or a character", autocomplete: "off", spellcheck: false, oninput: () => { at = 0; show(); } });
  const pick = (i: number) => { const it = found[i]; if (!it) return; box.close(); it.run(); };
  const mark = () => {
    [...rows.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === at)));
    rows.children[at]?.scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", `find-${at}`);
  };
  const show = () => {
    found = input.value.trim()
      ? all.map((f) => ({ f, by: fits(input.value, f.name, f.more) })).filter(({ by }) => by > 0).sort((a, b) => b.by - a.by).slice(0, 60).map(({ f }) => f)
      : commands;
    rows.replaceChildren(...found.map((f, i) => h("li", { id: `find-${i}`, role: "option", onclick: () => pick(i), onpointermove: () => { if (at !== i) { at = i; mark(); } } },
      h("span", {}, f.name), f.key ? keyCaps(f.key) : h("small", {}, f.about))));
    if (!found.length) rows.append(h("li", { class: "empty" }, "Nothing fits. Try one word, such as walk, export or mirror."));
    mark();
  };
  const box: HTMLDialogElement = showBox({ class: "finder", "aria-label": "Find anything", onclick: (e: Event) => { if (e.target === box) box.close(); }, onkeydown: (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (by && found.length) { e.preventDefault(); at = Math.abs(by) === 1 ? (at + by + found.length) % found.length : Math.min(Math.max(at + by, 0), found.length - 1); mark(); }
    if (e.key === "Enter") { e.preventDefault(); pick(at); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); box.close(); }
  } }, input, rows);
  show();
  input.focus();
  // The characters come from storage, and nobody has to wait for them to begin typing.
  void characters(studio.store).then((people) => {
    all = [...commands, ...joints, ...mine, ...people.map((c): Find => ({ name: c.name, about: "character", more: "wear use", run: () => void studio.attempt(async () => studio.wear(await c.load())) })), ...clips];
    if (box.open && input.value.trim()) show();
  });
}
