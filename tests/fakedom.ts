// Just enough of a browser's page for panels to be built and their buttons pressed. Nothing is drawn.
export class El extends EventTarget {
  children: El[] = [];
  parent: El | null = null;
  attributes: Record<string, string> = {};
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  classList = { add: () => {}, remove: () => {}, toggle: () => {} };
  className = "";
  value = "";
  text = "";
  hidden = false;
  disabled = false;
  checked = false;
  selected = false;
  open = false;
  type = "";
  width = 0;
  height = 0;
  clientWidth = 0;
  clientHeight = 0;
  scrollTop = 0;
  constructor(readonly tag: string) { super(); }
  get valueAsNumber(): number { return this.value === "" ? NaN : Number(this.value); }
  set valueAsNumber(v: number) { this.value = String(v); }
  get textContent(): string { return this.text + this.children.map((c) => c.textContent).join(""); }
  set textContent(t: string) { this.replaceChildren(); this.text = t; }
  get childElementCount(): number { return this.children.length; }
  get isConnected(): boolean { return this === page.body || Boolean(this.parent?.isConnected); }
  append(...all: (El | string)[]): void {
    for (const c of all) {
      const el = typeof c === "string" ? Object.assign(new El("#text"), { text: c }) : c;
      el.remove();
      el.parent = this;
      this.children.push(el);
    }
  }
  replaceChildren(...all: (El | string)[]): void { for (const c of [...this.children]) c.remove(); this.text = ""; this.append(...all); }
  contains(other: El | null): boolean { return other === this || this.children.some((c) => c.contains(other)); }
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  setAttribute(name: string, value: string): void { this.attributes[name] = value; }
  getAttribute(name: string): string | null { return this.attributes[name] ?? null; }
  /** Everything inside that has this tag, or this class with a dot before it. */
  all(what: string): El[] { return this.children.flatMap((c) => [...((what[0] === "." ? c.className.split(" ").includes(what.slice(1)) : c.tag === what) ? [c] : []), ...c.all(what)]); }
  querySelector(what: string): El { return this.all(what)[0] ?? new El("none"); }
  querySelectorAll(): El[] { return []; }
  closest(): null { return null; }
  focus(): void {}
  select(): void {}
  click(): void { this.dispatchEvent(new Event("click")); }
  showModal(): void {}
  close(): void { this.dispatchEvent(new Event("close")); }
  hidePopover(): void {}
  setPointerCapture(): void {}
  hasPointerCapture(): boolean { return true; }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, width: 100, height: 100 }; }
  getContext(): unknown { return new Proxy({}, { get: () => () => ({ width: 0 }) }); }
}

/** Tells an element that something happened to it, with what an event of that kind carries. */
export const fire = (el: EventTarget, type: string, carries: object = {}): void => { el.dispatchEvent(Object.assign(new Event(type), carries)); };
/** The button that says this. */
export const button = (inside: El, says: string): El => {
  const found = inside.all("button").find((b) => b.textContent === says);
  if (!found) throw new Error(`No button "${says}"`);
  return found;
};
export const settle = (): Promise<void> => new Promise((ok) => setTimeout(ok, 40));

export const page = {
  body: new El("body"),
  activeElement: null,
  fonts: { load: async () => [] },
  createElement: (tag: string) => new El(tag),
  createElementNS: (_: string, tag: string) => new El(tag),
};
const kept = new Map<string, string>();
const window_ = new EventTarget();
Object.assign(globalThis, {
  document: page,
  window: globalThis,
  Element: El,
  devicePixelRatio: 1,
  matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  addEventListener: window_.addEventListener.bind(window_),
  removeEventListener: window_.removeEventListener.bind(window_),
  dispatchEvent: window_.dispatchEvent.bind(window_),
  requestAnimationFrame: () => 0,
  ResizeObserver: class { observe(): void {} },
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
});
