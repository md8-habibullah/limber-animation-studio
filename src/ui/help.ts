import { markdown } from "../core/markdown";
import { h } from "./dom";
import { icon } from "./icons";
import { PAGES } from "./pages";

/*
 * The manual inside the app. It lies beside the work and not over it, so the steps can be followed
 * while they are read. The pages and their pictures come with the app, so it needs no internet.
 */
const TEXTS = import.meta.glob("../../docs/manual/*.md", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;
const PICTURES = import.meta.glob("../../docs/manual/images/*", { query: "?url", import: "default", eager: true }) as Record<string, string>;
const REPO = "https://github.com/md8-habibullah/limber-animation-studio/blob/main/docs/manual/";

let box: HTMLElement | null = null;
let read: HTMLElement | null = null;
let list: HTMLSelectElement | null = null;
const been: string[] = [];

/** Opens a page, such as "posing#hands". */
export async function openHelp(where = "README"): Promise<void> {
  if (!box) make();
  const [page = "README", part] = where.split("#");
  const text = TEXTS[`../../docs/manual/${page}.md`];
  if (!text) { await openHelp(); return; }
  if (been.at(-1) !== where) been.push(where);
  read!.innerHTML = markdown(await text(), {
    picture: (path) => PICTURES[`../../docs/manual/${path}`] ?? "",
    page: (to) => (/^https?:|^#/.test(to) ? to : /^[\w-]+\.md/.test(to) ? `#help:${to.replace(".md", "")}` : new URL(to, REPO).href),
  });
  if (PAGES.some(([id]) => id === page)) list!.value = page;
  if (!box!.matches(":popover-open")) box!.showPopover();
  const goal = part && read!.querySelector(`#${CSS.escape(part)}`);
  if (goal) goal.scrollIntoView({ block: "start" }); else read!.scrollTop = 0;
}
export const helpOpen = (): boolean => Boolean(box?.matches(":popover-open"));

function make(): void {
  read = h("article", { class: "manual-text", tabIndex: 0, onclick: (e: MouseEvent) => {
    const a = (e.target as Element).closest("a");
    const to = a?.getAttribute("href") ?? "";
    if (to.startsWith("#")) { e.preventDefault(); if (to.startsWith("#help:")) void openHelp(to.slice(6)); else read!.querySelector(`#${CSS.escape(decodeURIComponent(to.slice(1)))}`)?.scrollIntoView(); }
    const img = (e.target as Element).closest("img");
    if (img) img.classList.toggle("large");
  } });
  list = h("select", { "aria-label": "Page of the manual", onchange: () => void openHelp(list!.value) }, PAGES.map(([id, name]) => h("option", { value: id }, name)));
  const back = h("button", { class: "quiet-button", title: "The page before", onclick: () => { been.pop(); const to = been.pop(); if (to) void openHelp(to); } }, "Back");
  const head = h("header", {}, icon("grip"), back, list, h("span", { class: "gap" }), h("button", { class: "quiet-button", "aria-label": "Close the manual", title: "Close", onclick: () => box!.hidePopover() }, icon("close")));
  box = h("section", { class: "manual", "aria-label": "Manual", onkeydown: (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); box!.hidePopover(); } } }, head, read);
  box.popover = "manual";
  document.body.append(box);
  let from: { x: number; y: number; left: number; top: number } | null = null;
  head.addEventListener("pointerdown", (e) => {
    if ((e.target as Element).closest("button, select")) return;
    head.setPointerCapture(e.pointerId);
    const { left, top } = box!.getBoundingClientRect();
    from = { x: e.clientX, y: e.clientY, left, top };
  });
  head.addEventListener("pointermove", (e) => {
    if (!from || !head.hasPointerCapture(e.pointerId)) return;
    Object.assign(box!.style, { left: `${Math.min(innerWidth - 80, Math.max(80 - box!.offsetWidth, from.left + e.clientX - from.x))}px`, top: `${Math.min(innerHeight - 40, Math.max(0, from.top + e.clientY - from.y))}px`, right: "auto", bottom: "auto" });
  });
  head.addEventListener("pointerup", () => { from = null; });
}

let mouse = { x: -1, y: -1 };
addEventListener("pointermove", (e) => { mouse = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
/** The page about what is under the pointer, or about what has the focus. */
export function helpHere(): void {
  const under = mouse.x < 0 ? null : document.elementFromPoint(mouse.x, mouse.y);
  const where = (el: Element | null) => el?.closest<HTMLElement>("[data-help]")?.dataset.help;
  void openHelp(where(under) ?? where(document.activeElement));
}
