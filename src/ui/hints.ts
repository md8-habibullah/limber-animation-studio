import { h } from "./dom";
import { wordsFor } from "./hintwords";
import { keyCaps } from "./keys";

/*
 * The hint beside whatever the pointer rests on, or what the Tab key reached. The words come from the
 * control's own `title`, or from the list in hintwords.ts. The browser's own hints are small, late and
 * never come for the keyboard, so the title steps aside while this one is shown.
 */
const ON = "button, summary, select, input, textarea, label, .dial, .button, [title]";
const WAIT = 450;

/** What is written on a control, without the value it has now. */
export function labelOf(el: Element): string {
  const label = el.closest("label");
  const from = label?.querySelector("span, strong") ?? label ?? el;
  const text = (el.getAttribute("aria-label") ?? "") || (from.textContent ?? "") || (el as HTMLInputElement).placeholder || "";
  return text.trim().replace(/\s+/g, " ");
}
/** "Play or pause (Space)" says what it does and which key does the same. */
export function split(title: string): { text: string; key: string | null } {
  const [, text, key] = /^(.*\S)\s*\(((?:(?:Ctrl|Shift|Alt)\+)*(?:[A-Z][a-z]+(?: up| down)?|F\d\d?|\S))\)$/.exec(title) ?? [];
  return text && key ? { text, key } : { text: title, key: null };
}

/** The whole control, so a label and the box in it count as one. */
export const controlAt = (start: Element | null): HTMLElement | null => {
  const el = start?.closest?.<HTMLElement>(ON);
  return !el || el.closest(".finder, .menu, .manual, .guide") ? null : el.closest("label") ?? el;
};
/** What a control says about itself, and the element whose title says it. */
export const wordsOn = (el: HTMLElement): { title: string; owner: HTMLElement | null } | null => {
  const own = el.title ? el : [...el.querySelectorAll<HTMLElement>("[title]")].find((e) => e.title && el.matches("label")) ?? null;
  const words = own ? null : wordsFor(labelOf(el), el.closest<HTMLElement>("[data-help]")?.dataset.help);
  // A title further out is about more than this control, but better than nothing.
  const out = own ?? el.parentElement?.closest<HTMLElement>("[title]") ?? null;
  const title = own?.title ?? words ?? (out?.matches(".dock-head") ? "" : out?.title);
  return title ? { title, owner: out } : null;
};

export function showHints(): void {
  const bubble = h("div", { class: "bubble", role: "tooltip" });
  bubble.popover = "manual";
  document.body.append(bubble);
  let on: HTMLElement | null = null, timer = 0, shut = 0;
  /** Where the pointer pressed last. Until it moves on, a hint would only cover what appeared there. */
  let pressed: readonly [number, number] | null = null;
  /** The element whose title is put aside while its hint is shown. */
  let held: HTMLElement | null = null;

  const hide = () => {
    clearTimeout(timer);
    if (held) { if (!held.title) held.title = held.dataset.tip ?? ""; delete held.dataset.tip; held.removeAttribute("aria-description"); }
    held = null;
    if (bubble.matches(":popover-open")) { bubble.hidePopover(); shut = performance.now(); }
    on = null;
  };
  const show = (el: HTMLElement) => {
    const words = el.isConnected && el.checkVisibility() ? wordsOn(el) : null;
    if (!words) return;
    const { text, key } = split(words.title);
    bubble.replaceChildren(h("span", {}, text), ...(key ? [keyCaps(key)] : []));
    if (words.owner?.title) { held = words.owner; held.dataset.tip = held.title; held.setAttribute("aria-description", held.title); held.title = ""; }
    bubble.showPopover();
    // Beside the tall row of tools, and otherwise below or above.
    const at = el.getBoundingClientRect(), { width, height } = bubble.getBoundingClientRect();
    const beside = Boolean(el.closest(".rail"));
    const low = at.bottom + 7 + height < innerHeight;
    const x = beside ? at.left - width - 8 : at.left + Math.min(0, at.width / 2 - 20);
    const y = beside ? at.top + (at.height - height) / 2 : low ? at.bottom + 7 : at.top - height - 7;
    bubble.style.left = `${Math.max(6, Math.min(x, innerWidth - width - 6))}px`;
    bubble.style.top = `${Math.max(6, Math.min(y, innerHeight - height - 6))}px`;
  };
  const come = (start: Element | null, wait: number) => {
    const el = controlAt(start);
    if (el === on) return;
    hide();
    on = el;
    // From one control to the next there is no need to wait again.
    if (el) timer = window.setTimeout(() => show(el), performance.now() - shut < 500 ? 60 : wait);
  };
  addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch" || e.buttons || (pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) < 4)) return;
    pressed = null;
    come(e.target as Element, WAIT);
  }, { passive: true });
  addEventListener("pointerdown", (e) => { pressed = [e.clientX, e.clientY]; }, { capture: true, passive: true });
  document.documentElement.addEventListener("pointerleave", hide);
  addEventListener("focusin", (e) => { if ((e.target as Element).matches(":focus-visible") && !(e.target as Element).matches("input:not([type=range]):not([type=checkbox]), textarea")) come(e.target as Element, 700); });
  for (const type of ["pointerdown", "keydown", "wheel", "focusout", "blur"]) addEventListener(type, hide, { capture: true, passive: true });
}
