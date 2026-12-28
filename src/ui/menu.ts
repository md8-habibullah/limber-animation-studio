import type { CommandName } from "../commands/list";
import { keyOf } from "../commands/keys";
import { h } from "./dom";

/* The short menu that a right-click opens. */

export interface Item { readonly name: string; readonly run: () => void; readonly key?: CommandName; readonly off?: boolean; readonly on?: boolean }
export type Entry = Item | "line" | "" | 0 | null | false | undefined;

let open: HTMLElement | null = null;
export function showMenu(at: { clientX: number; clientY: number }, entries: readonly Entry[]): void {
  open?.remove();
  const rows = entries.filter((e): e is Item | "line" => Boolean(e));
  const before = document.activeElement as HTMLElement | null;
  const menu = h("div", { class: "menu", role: "menu", onkeydown: (e: KeyboardEvent) => {
    const all = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    e.stopPropagation();
    if (by) { e.preventDefault(); all[(all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length]?.focus(); }
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); menu.hidePopover(); }
  } }, ...rows.map((r) => (r === "line" ? h("hr", {}) : h("button", { role: "menuitem", disabled: r.off, onclick: () => { menu.hidePopover(); r.run(); } },
    h("i", {}, r.on ? "•" : ""), h("span", {}, r.name), r.key && keyOf(r.key) ? h("small", {}, keyOf(r.key)) : null))));
  menu.popover = "auto";
  menu.addEventListener("toggle", (e) => { if ((e as ToggleEvent).newState === "closed") { menu.remove(); if (open === menu) open = null; if (document.activeElement === document.body) before?.focus?.(); } });
  document.body.append(menu);
  open = menu;
  menu.showPopover();
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(at.clientX, innerWidth - width - 6)}px`;
  menu.style.top = `${Math.min(at.clientY, innerHeight - height - 6)}px`;
  menu.querySelector("button")?.focus({ preventScroll: true });
}
