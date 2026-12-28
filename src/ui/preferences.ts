import { type CommandName, infoOf } from "../commands/list";
import { clashes, KEY_GROUPS, keysOf, type KeyStyle, pressedOf } from "../commands/keys";
import { resetSpace } from "./dock";
import { check, h, pick, showBox } from "./dom";
import { keyCaps } from "./keys";
import { set, settings } from "./settings";

/** Keys, steps and how things behave. Every change counts at once. */
export function showPreferences(): void {
  if (document.querySelector("dialog[open]")) return;
  const keys = h("div", { class: "key-table" });
  let asking: CommandName | null = null;
  const give = (name: CommandName, list: readonly string[] | null) => {
    const { [name]: _, ...rest } = settings().keys;
    set({ keys: list ? { ...rest, [name]: list } : rest });
    showAll();
  };
  const showAll = () => {
    const doubled = clashes();
    keys.replaceChildren(...KEY_GROUPS.map(([title, names]) => h("section", {}, h("h3", {}, title), h("ul", {}, ...names.map((name) => {
      const mine = keysOf(name);
      const own = settings().keys[name] !== undefined;
      const others = [...new Set(mine.flatMap((k) => (doubled.get(k) ?? []).filter((n) => n !== name)))];
      return h("li", { class: others.length ? "clash" : "" }, h("span", {}, infoOf(name).title, others.length ? h("small", {}, `Also ${others.map((n) => infoOf(n).title.toLowerCase()).join(", ")}`) : null),
        h("button", { class: `key-set${asking === name ? " asking" : ""}`, title: "Click, then press the new key", onclick: () => { asking = asking === name ? null : name; showAll(); } },
          ...(asking === name ? ["Press a key"] : mine.length ? mine.slice(0, 2).map(keyCaps) : ["None"])),
        h("button", { class: "quiet-button", disabled: !own, title: "As it came", "aria-label": `${infoOf(name).title}: as it came`, onclick: () => give(name, null) }, "Reset"),
        h("button", { class: "quiet-button", disabled: !mine.length, title: "No key for this", "aria-label": `${infoOf(name).title}: no key`, onclick: () => give(name, []) }, "None"));
    })))));
    if (asking) keys.querySelector<HTMLElement>(".asking")?.focus();
  };
  const number = (label: string, value: number, min: number, max: number, step: number, unit: string, onset: (v: number) => void) => {
    const input = h("input", { type: "number", min: String(min), max: String(max), step: String(step), value: String(value), onchange: () => onset(Math.min(max, Math.max(min, input.valueAsNumber || value))) });
    return h("label", { class: "pick line" }, h("span", {}, label), input, h("small", {}, unit));
  };
  const s = settings();
  const box: HTMLDialogElement = showBox({ class: "box prefs", "aria-label": "Preferences", onclick: (e: Event) => { if (e.target === box) box.close(); } },
    h("h2", {}, "Preferences"),
    h("div", { class: "prefs-top" },
      h("section", {}, h("h3", {}, "Screen"),
        check("Simple: hide what a beginner does not need", s.simple, (simple) => set({ simple })),
        pick("The camera follows", [["body", "The body"], ["joint", "The picked joint"], ["nothing", "Nothing"]] as const, s.follow, (follow) => set({ follow })),
        h("div", { class: "buttons" }, h("button", { onclick: resetSpace }, "Put the panels of this workspace back"))),
      h("section", {}, h("h3", {}, "Posing"),
        pick("Handles turn along", [["own", "The joint"], ["world", "The world"]] as const, s.space, (space) => set({ space })),
        check("Turn and move in steps", s.snap, (snap) => set({ snap })),
        number("Turns by", s.turnStep, 1, 90, 1, "degrees", (turnStep) => set({ turnStep })), number("Moves by", s.moveStep, 0.5, 100, 0.5, "cm", (moveStep) => set({ moveStep }))),
      h("section", {}, h("h3", {}, "Time"),
        number("New animations have", s.fps, 6, 120, 1, "frames a second", (fps) => set({ fps: Math.round(fps) })),
        check("Hear the sound while the timeline is dragged", s.scrub, (scrub) => set({ scrub })))),
    h("div", { class: "keys-head" }, h("h2", {}, "Keys"), pick("Style", [["standard", "Standard, as in Unity, Unreal and Maya"], ["blender", "Blender"]] as const, s.keyStyle, (keyStyle: KeyStyle) => { set({ keyStyle }); showAll(); }), h("button", { onclick: () => { set({ keys: {} }); showAll(); } }, "All keys as they came")),
    keys, h("div", { class: "buttons end" }, h("button", { class: "primary", onclick: () => box.close() }, "Done")));
  box.addEventListener("keydown", (e) => {
    if (!asking || ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const name = asking;
    asking = null;
    const key = pressedOf(e)[0];
    if (e.key === "Escape" && name !== "let_go") { showAll(); return; }
    if (key) give(name, [key]); else showAll();
  }, true);
  showAll();
}
