import { fits } from "../commands/keys";
import type { Motion } from "../core/motion";
import { h, showBox } from "./dom";
import type { Studio } from "./studio";

/** Asks for one of the animations by name. Gives back what reads it, or null. */
export function findAnimation(studio: Studio, title: string): Promise<(() => Motion) | null> {
  return new Promise((ok) => {
    let said: (() => Motion) | null = null;
    const all = [
      ...studio.saved.map((s) => ({ name: s.motion.name, about: "mine", more: "my", read: () => studio.savedMotion(s) })),
      ...studio.library.index.clips.map((c) => ({ name: c.name, about: c.category, more: `${c.id} ${c.category}`, read: () => studio.libraryMotion(c.id) })),
    ];
    let found = all;
    let at = 0;
    const rows = h("ul", { class: "finds", role: "listbox" });
    const mark = () => { [...rows.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === at))); rows.children[at]?.scrollIntoView({ block: "nearest" }); };
    const take = (i: number) => { if (!found[i]) return; said = found[i].read; box.close(); };
    const show = () => {
      found = input.value.trim() ? all.map((f) => ({ f, by: fits(input.value, f.name, f.more) })).filter(({ by }) => by > 0).sort((a, b) => b.by - a.by).map(({ f }) => f) : all;
      at = 0;
      rows.replaceChildren(...found.map((f, i) => h("li", { role: "option", onclick: () => take(i) }, h("span", {}, f.name), h("small", {}, f.about))));
      if (!found.length) rows.append(h("li", { class: "empty" }, "No animation fits. Try one word, such as walk."));
      mark();
    };
    const input = h("input", { type: "search", class: "find", placeholder: title, "aria-label": title, autocomplete: "off", spellcheck: false, oninput: show });
    const box: HTMLDialogElement = showBox({ class: "finder", "aria-label": title, onclose: () => ok(said), onclick: (e: Event) => { if (e.target === box) box.close(); }, onkeydown: (e: KeyboardEvent) => {
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (by && found.length) { e.preventDefault(); at = (at + by + found.length) % found.length; mark(); }
      if (e.key === "Enter") { e.preventDefault(); take(at); }
    } }, input, rows);
    show();
    input.focus();
  });
}
