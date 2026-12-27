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
