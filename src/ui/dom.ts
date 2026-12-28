type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Makes an element. `on…` keys are listeners, `class` is the class list, the rest are properties or attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value as EventListener);
    else if (key === "class") el.className = value as string;
    else if (key in el && !key.startsWith("aria")) (el as unknown as Props)[key] = value;
    else el.setAttribute(key, String(value));
  }
  el.append(...children.flat().filter((c): c is Node | string => Boolean(c)));
  return el;
}

export interface SliderOptions {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  show?: (v: number) => string;
  title?: string;
  /** While it is being dragged. */
  onmove?: (v: number) => void;
  /** Once, when it is let go. */
  onset?: (v: number) => void;
}

export function slider(o: SliderOptions): HTMLElement & { value: number } {
  const show = o.show ?? ((v: number) => String(v));
  const out = h("output", {}, show(o.value));
  const input = h("input", {
    type: "range", min: String(o.min), max: String(o.max), step: String(o.step), title: o.title,
    oninput: () => { out.textContent = show(input.valueAsNumber); o.onmove?.(input.valueAsNumber); },
    onchange: () => o.onset?.(input.valueAsNumber),
  });
  input.value = String(o.value);
  const el = h("label", { class: "slider" }, h("span", {}, o.label), out, input);
  return Object.defineProperty(el, "value", {
    get: () => input.valueAsNumber,
    set: (v: number) => { input.value = String(v); out.textContent = show(v); },
  }) as unknown as HTMLElement & { value: number };
}

export function check(label: string, on: boolean, onset: (on: boolean) => void, title?: string): HTMLLabelElement {
  const input = h("input", { type: "checkbox", checked: on, onchange: () => onset(input.checked) });
  return h("label", { class: "check", title }, input, label);
}

export function pick<T extends string>(label: string, options: readonly (readonly [T, string])[], value: T, onset: (v: T) => void): HTMLLabelElement {
  const select = h("select", { onchange: () => onset(select.value as T) },
    options.map(([v, text]) => h("option", { value: v, selected: v === value }, text)));
  return h("label", { class: "pick" }, h("span", {}, label), select);
}

export const percent = (v: number) => `${Math.round(v * 100)}%`;

export interface FilesOptions { accept?: string; many?: boolean; folder?: boolean; class?: string; title?: string }
/** A button that asks for files. Each keeps the path it had in the folder it came from. */
export function filesButton(label: Child | Child[], onfiles: (files: File[]) => void, o: FilesOptions = {}): HTMLLabelElement {
  const input = h("input", { type: "file", accept: o.folder ? undefined : o.accept, multiple: Boolean(o.many), webkitdirectory: o.folder || undefined, class: "hidden-input", onchange: () => {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length) onfiles(files);
  } });
  return h("label", { class: o.class ?? "button", title: o.title }, ...[label].flat(), input);
}

/** Gives the keyboard back when a box closes. The browser leaves it in there until it draws again, and a quick Ctrl+S would be lost. */
export function freeKeys(box: HTMLDialogElement): void {
  const shut = box.close.bind(box);
  box.close = (said) => { shut(said); if (box.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); };
}

/** Shows a box over the page until it is closed. The keys of the page behind it rest meanwhile. */
export function showBox(props: Props, ...children: (Child | Child[])[]): HTMLDialogElement {
  const box = h("dialog", props, ...children);
  box.addEventListener("keydown", (e) => { if (box.open) e.stopPropagation(); });
  box.addEventListener("close", () => box.remove());
  freeKeys(box);
  document.body.append(box);
  box.showModal();
  return box;
}

/** Lets a box that floats over the page be carried by its head. */
export function draggable(box: HTMLElement, head: string): void {
  let from: { x: number; y: number; left: number; top: number } | null = null;
  box.addEventListener("pointerdown", (e) => {
    const on = e.target as Element;
    if (!on.closest(head) || on.closest("button, select")) return;
    box.setPointerCapture(e.pointerId);
    const { left, top } = box.getBoundingClientRect();
    from = { x: e.clientX, y: e.clientY, left, top };
  });
  box.addEventListener("pointermove", (e) => {
    if (!from || !box.hasPointerCapture(e.pointerId)) return;
    Object.assign(box.style, { left: `${Math.min(innerWidth - 80, Math.max(80 - box.offsetWidth, from.left + e.clientX - from.x))}px`, top: `${Math.min(innerHeight - 40, Math.max(0, from.top + e.clientY - from.y))}px`, right: "auto", bottom: "auto" });
  });
  for (const end of ["pointerup", "pointercancel"]) box.addEventListener(end, () => { from = null; });
}

/** Asks one question with a few answers. Gives back null when it is closed without one. */
export function ask<T extends string>(title: string, text: string, answers: readonly (readonly [T, string])[], unasked?: { readonly no: string; readonly signal: AbortSignal | undefined }): Promise<T | null> {
  return new Promise((ok) => {
    let said: T | null = null;
    const no = h("button", { class: "quiet-button", onclick: () => box.close() }, unasked?.no ?? "Cancel");
    const box = showBox({ class: "box", "aria-label": title, onclose: () => ok(said) }, h("h2", {}, title), h("p", {}, text),
      h("div", { class: "buttons end" }, ...answers.map(([id, label], n) => h("button", { class: n ? "" : "primary", onclick: () => { said = id; box.close(); } }, label)), no));
    if (!unasked) return;
    // It comes up while the person may be typing, so Enter or Space must not mean yes.
    no.focus();
    unasked.signal?.addEventListener("abort", () => box.close(), { once: true });
  });
}

/** Asks for a name. Gives back null when it is closed without one. */
export function askName(title: string, now: string, answer = "Save"): Promise<string | null> {
  return new Promise((ok) => {
    let said: string | null = null;
    const input = h("input", { type: "text", value: now, "aria-label": title, maxLength: 200 });
    const box = showBox({ class: "box", "aria-label": title, onclose: () => ok(said) },
      h("form", { class: "tool-part", onsubmit: (e: Event) => { e.preventDefault(); said = input.value.trim() || null; if (said) box.close(); } },
        h("h2", {}, title), input, h("div", { class: "buttons end" }, h("button", { class: "primary", type: "submit" }, answer), h("button", { class: "quiet-button", type: "button", onclick: () => box.close() }, "Cancel"))));
    input.select();
  });
}
/** Asks before something is lost for good. */
export const askToDelete = async (title: string, text: string): Promise<boolean> => (await ask(title, text, [["yes", "Delete"]])) === "yes";

/** Opens the computer's own box for choosing files. */
export function chooseFiles(accept: string, many: boolean): Promise<File[]> {
  return new Promise((ok) => {
    const input = h("input", { type: "file", accept, multiple: many, onchange: () => ok([...(input.files ?? [])]), oncancel: () => ok([]) });
    input.click();
  });
}

const door = new MessageChannel();
const inside: (() => void)[] = [];
door.port1.onmessage = () => inside.shift()?.();
/** Names in a row, the first ones only when there are many. */
export const few = (names: readonly string[], most = 12): string => (names.length > most ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : names.join(", "));
/** Lets the page draw and answer between two pieces of long work. A timer would be slowed down in a tab nobody looks at. */
export const breathe = (): Promise<void> => new Promise((ok) => { inside.push(ok); door.port2.postMessage(0); });
