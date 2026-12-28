import { askName, h } from "./dom";
import { icon } from "./icons";
import { showMenu } from "./menu";
import { type Edge, type Layout, onSettings, type PanelId, set, settings } from "./settings";

/*
 * Where the panels are. Each edge of the window holds a stack of them, and the character has what is
 * left. A workspace is one such arrangement, and changing it is remembered at once.
 */

const EDGES = ["left", "right", "low"] as const;
export const PANEL_NAMES: Readonly<Record<PanelId, string>> = { library: "Library", joints: "Joints", tools: "Tools", time: "Timeline" };
const START: Readonly<Record<string, Layout>> = {
  Setup: { left: ["library"], right: ["tools"], low: [], size: { left: 330, right: 372, low: 236 }, tool: "Surface" },
  Animate: { left: ["joints"], right: ["tools"], low: ["time"], size: { left: 270, right: 372, low: 330 }, tool: "Pose" },
  Browse: { left: ["library"], right: ["tools"], low: ["time"], size: { left: 300, right: 372, low: 236 }, tool: "Pose" },
  Scene: { left: ["library"], right: ["tools"], low: [], size: { left: 270, right: 400, low: 236 }, tool: "Story" },
};
export const BUILT_IN_SPACES = Object.keys(START);
export const spaces = (): string[] => [...BUILT_IN_SPACES, ...settings().own];
const LEAST: Readonly<Record<Edge, number>> = { left: 200, right: 300, low: 120 };
const now = (): Layout => settings().layouts[settings().workspace] ?? START[settings().workspace] ?? START.Browse!;
const edgeOf = (l: Layout, id: PanelId): Edge | null => EDGES.find((e) => l[e].includes(id)) ?? null;

/** Changes the workspace that is open. */
export function arrangePanels(change: Partial<Layout>): void {
  const { workspace, layouts } = settings();
  set({ layouts: { ...layouts, [workspace]: { ...now(), ...change } } });
}
export const isShown = (id: PanelId): boolean => edgeOf(now(), id) !== null;
const without = (l: Layout, id: PanelId) => Object.fromEntries(EDGES.map((e) => [e, l[e].filter((p) => p !== id)])) as Record<Edge, PanelId[]>;
export function movePanel(id: PanelId, edge: Edge | null, at = 99): void {
  const left = without(now(), id);
  if (edge) left[edge].splice(at, 0, id);
  arrangePanels(left);
}
/** Shows a panel where it is by default, or hides it. */
export function togglePanel(id: PanelId): void {
  movePanel(id, isShown(id) ? null : EDGES.find((e) => START[settings().workspace]?.[e].includes(id)) ?? ({ library: "left", joints: "left", tools: "right", time: "low" } as const)[id]);
}
export const resetSpace = (): void => { const { [settings().workspace]: _, ...layouts } = settings().layouts; set({ layouts }); };
export const openSpace = (name: string): void => { if (spaces().includes(name)) set({ workspace: name }); };
export async function newSpace(): Promise<void> {
  const name = await askName("Name for this workspace", "My workspace");
  if (!name) return;
  const free = spaces().includes(name) ? `${name} ${spaces().length + 1}` : name;
  set({ own: [...settings().own, free], layouts: { ...settings().layouts, [free]: now() }, workspace: free });
}
export function dropSpace(name: string): void {
  const { [name]: _, ...layouts } = settings().layouts;
  set({ own: settings().own.filter((n) => n !== name), layouts, workspace: "Browse" });
}
export const toolHere = (): string | undefined => now().tool;

/** Lays the panels out in `app` and keeps them so. */
export class Dock {
  private readonly edges: Record<Edge, HTMLElement>;
  private readonly bars: Record<Edge, HTMLElement>;
  private readonly frames = new Map<PanelId, HTMLElement>();
  /** Told after the panels moved. */
  onchange: () => void = () => {};
  /** Somebody wants to know how a panel is used. */
  onhow: (id: PanelId) => void = () => {};

  constructor(private readonly app: HTMLElement, panels: Readonly<Record<PanelId, HTMLElement>>) {
    const edge = (e: Edge) => h("div", { class: `edge ${e}` });
    this.edges = { left: edge("left"), right: edge("right"), low: edge("low") };
    this.bars = { left: this.bar("left"), right: this.bar("right"), low: this.bar("low") };
    for (const [id, panel] of Object.entries(panels) as [PanelId, HTMLElement][]) this.frames.set(id, this.frame(id, panel));
    app.append(...Object.values(this.edges), ...Object.values(this.bars));
    onSettings((was) => { if (was.layouts !== settings().layouts || was.workspace !== settings().workspace) this.show(); });
    this.show();
  }

  private frame(id: PanelId, panel: HTMLElement): HTMLElement {
    const hide = h("button", { class: "quiet-button", title: `Hide ${PANEL_NAMES[id].toLowerCase()}. The View menu brings it back`, "aria-label": `Hide ${PANEL_NAMES[id].toLowerCase()}`, onclick: () => movePanel(id, null) }, icon("close"));
    const head = h("header", { class: "dock-head", title: "Drag it to another edge, or right-click", oncontextmenu: (e: MouseEvent) => {
      e.preventDefault();
      const here = edgeOf(now(), id);
      showMenu(e, [
        ...([["left", "Move to the left"], ["right", "Move to the right"], ["low", "Move below"]] as const).filter(([to]) => to !== here).map(([to, name]) => ({ name, run: () => movePanel(id, to) })),
        { name: "Hide", run: () => movePanel(id, null) },
        { name: "Put this workspace back as it was", run: resetSpace },
      ]);
    } }, icon("grip"), h("span", {}, PANEL_NAMES[id]), h("span", { class: "gap" }),
      h("button", { class: "quiet-button how", title: "Shows step by step what to do here", "aria-pressed": "false", onclick: () => this.onhow(id) }, "How to"), hide);
    head.addEventListener("pointerdown", (e) => { if (e.button === 0 && !(e.target as Element).closest("button")) this.carry(id, head, e); });
    return h("div", { class: `dock dock-${id}`, "data-panel": id }, head, panel);
  }

  /** Follows the pointer with a panel until it is let go over an edge. */
  private carry(id: PanelId, head: HTMLElement, down: PointerEvent): void {
    let sign: HTMLElement | null = null;
    let goal: { edge: Edge; at: number } | null = null;
    const move = (e: PointerEvent) => {
      if (!sign && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6) return;
      if (!sign) { sign = h("div", { class: "dock-goal" }); document.body.append(sign); document.body.classList.add("carrying"); }
      const box = this.app.getBoundingClientRect();
      const [x, y] = [e.clientX - box.left, e.clientY - box.top];
      const edge: Edge | null = x < box.width * 0.24 ? "left" : x > box.width * 0.76 ? "right" : y > box.height * 0.6 ? "low" : null;
      if (!edge) { goal = null; sign.hidden = true; return; }
      const others = [...this.edges[edge].children].filter((c) => c instanceof HTMLElement && c.dataset.panel && c.dataset.panel !== id) as HTMLElement[];
      const before = others.findIndex((c) => { const r = c.getBoundingClientRect(); return edge === "low" ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2; });
      goal = { edge, at: before < 0 ? 99 : before };
      const { size } = now();
      const [w, t] = [size[edge], others.length ? 0.5 : 1];
      const top = 52;
      const mark = edge === "low" ? { left: 0, top: box.height - w, width: box.width, height: w }
        : { left: edge === "left" ? 0 : box.width - w, top: top + (before === 0 || !others.length ? 0 : (box.height - top) * t), width: w, height: (box.height - top) * t };
      sign.hidden = false;
      Object.assign(sign.style, Object.fromEntries(Object.entries(mark).map(([k, v]) => [k, `${v + (k === "left" ? box.left : k === "top" ? box.top : 0)}px`])));
    };
    const end = (e: PointerEvent) => {
      head.releasePointerCapture(e.pointerId);
      for (const [name, fn] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]] as const) head.removeEventListener(name, fn);
      sign?.remove();
      document.body.classList.remove("carrying");
      if (e.type === "pointerup" && sign && goal) movePanel(id, goal.edge, goal.at);
    };
    head.setPointerCapture(down.pointerId);
    for (const [name, fn] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]] as const) head.addEventListener(name, fn);
  }

  /** The line between an edge and the character, which makes the edge wider or narrower. */
  private bar(edge: Edge): HTMLElement {
    const most = () => (edge === "low" ? this.app.clientHeight * 0.65 : this.app.clientWidth * 0.42);
    const put = (v: number) => {
      const size = Math.round(Math.min(most(), Math.max(LEAST[edge], v)));
      this.app.style.setProperty(`--${edge}`, `${size}px`);
      return size;
    };
    const bar = h("div", { class: `splitter ${edge}`, tabIndex: 0, role: "separator", "aria-orientation": edge === "low" ? "horizontal" : "vertical", "aria-label": `Size of the ${edge === "low" ? "lower" : edge} panels`,
      ondblclick: () => arrangePanels({ size: { ...now().size, [edge]: (START[settings().workspace] ?? START.Browse!).size[edge] } }),
      onkeydown: (e: KeyboardEvent) => {
        const by = { ArrowLeft: edge === "right" ? 1 : -1, ArrowRight: edge === "right" ? -1 : 1, ArrowUp: edge === "low" ? 1 : 0, ArrowDown: edge === "low" ? -1 : 0 }[e.key];
        if (!by) return;
        e.preventDefault(); e.stopPropagation();
        arrangePanels({ size: { ...now().size, [edge]: put(now().size[edge] + by * 20) } });
      } });
    let size = 0;
    bar.addEventListener("pointerdown", (e) => { bar.setPointerCapture(e.pointerId); size = now().size[edge]; });
    bar.addEventListener("pointermove", (e) => {
      if (!bar.hasPointerCapture(e.pointerId)) return;
      const box = this.app.getBoundingClientRect();
      size = put(edge === "left" ? e.clientX - box.left : edge === "right" ? box.right - e.clientX : box.bottom - e.clientY);
    });
    bar.addEventListener("pointerup", () => { if (size) arrangePanels({ size: { ...now().size, [edge]: size } }); });
    return bar;
  }

  /** The line between two panels on the same edge. */
  private inner(edge: Edge, first: PanelId, second: PanelId): HTMLElement {
    const bar = h("div", { class: "inner-splitter", role: "separator", "aria-label": `Between ${PANEL_NAMES[first].toLowerCase()} and ${PANEL_NAMES[second].toLowerCase()}` });
    let share: [number, number] | null = null;
    bar.addEventListener("pointerdown", (e) => bar.setPointerCapture(e.pointerId));
    bar.addEventListener("pointermove", (e) => {
      if (!bar.hasPointerCapture(e.pointerId)) return;
      const [a, b] = [this.frames.get(first)!, this.frames.get(second)!];
      const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
      const part = edge === "low" ? (e.clientX - ra.left) / (rb.right - ra.left) : (e.clientY - ra.top) / (rb.bottom - ra.top);
      const all = (now().share?.[first] ?? 1) + (now().share?.[second] ?? 1);
      const one = Math.min(0.85, Math.max(0.15, part)) * all;
      share = [one, all - one];
      a.style.flexGrow = String(share[0]);
      b.style.flexGrow = String(share[1]);
    });
    bar.addEventListener("pointerup", () => { if (share) arrangePanels({ share: { ...now().share, [first]: share[0], [second]: share[1] } }); });
    return bar;
  }

  private show(): void {
    const l = now();
    for (const e of EDGES) {
      this.edges[e].replaceChildren(...l[e].flatMap((id, i) => {
        const frame = this.frames.get(id)!;
        frame.style.flexGrow = String(l.share?.[id] ?? 1);
        return i ? [this.inner(e, l[e][i - 1]!, id), frame] : [frame];
      }));
      this.app.style.setProperty(`--${e}`, l[e].length ? `${l.size[e]}px` : "0px");
      this.bars[e].hidden = !l[e].length;
    }
    this.onchange();
  }
}
