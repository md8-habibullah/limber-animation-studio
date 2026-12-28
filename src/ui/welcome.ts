import { h, showBox } from "./dom";
import { type Icon, icon } from "./icons";

/*
 * What a person sees the first time: a welcome with a few ways to begin. How far they came is kept in
 * the browser after each step, so loading the page again goes on where they were, and skipping is final.
 */
export type Part = "welcome" | "tour" | "first" | "done";
export interface Way { readonly part: Part; readonly step: number }

const PLACE = "limber.guided";
const PARTS: readonly Part[] = ["welcome", "tour", "first", "done"];
/** For a browser that keeps nothing. It lasts until the page closes. */
let unkept: string | null = null;

/** Reads what was kept. Whatever is damaged begins at the welcome again, and nothing kept is null. */
export function readWay(text: string | null): Way | null {
  if (text === null) return null;
  // Versions before 1.1 wrote "yes", or how often they had asked.
  if (text === "yes" || text === "3") return { part: "done", step: 0 };
  try {
    const { part, step } = JSON.parse(text) as Partial<Way>;
    if (PARTS.includes(part!)) return { part: part!, step: Number.isInteger(step) && step! > 0 && step! < 100 ? step! : 0 };
  } catch { /* Then it begins again. */ }
  return { part: "welcome", step: 0 };
}
export function wayNow(): Way | null {
  try { return readWay(localStorage.getItem(PLACE) ?? unkept); } catch { return readWay(unkept); }
}
export function keepWay(part: Part, step = 0): void {
  unkept = part === "done" ? "yes" : JSON.stringify({ part, step });
  try { localStorage.setItem(PLACE, unkept); } catch { /* It works until the page closes. */ }
}

/** One way to begin. */
export interface Beginning { readonly icon: Icon; readonly name: string; readonly about: string; readonly run: () => void }
/** Shows the welcome until a way is chosen or it is skipped. */
export function showWelcome(ways: readonly Beginning[], onend: (skipped: boolean) => void): void {
  if (document.querySelector("dialog[open]")) return;
  let chosen: Beginning | null = null;
  const box: HTMLDialogElement = showBox({ class: "welcome", "aria-labelledby": "welcome-title", onclose: () => { onend(!chosen); chosen?.run(); } },
    h("h1", { id: "welcome-title" }, "Welcome to Limber"),
    h("p", {}, "Here you bring 3D characters to life. Start from a ready animation, change it by hand, and export it for your game or film."),
    h("h2", {}, "How do you want to begin?"),
    h("ul", {}, ...ways.map((w, n) => h("li", {}, h("button", { class: n ? "" : "primary", autofocus: !n, onclick: () => { chosen = w; box.close(); } }, icon(w.icon), h("span", {}, h("b", {}, w.name), h("small", {}, w.about)))))),
    h("footer", {}, h("p", {}, "You find this again under Help, at the top."), h("button", { class: "skip", onclick: () => box.close() }, "Skip")));
}
