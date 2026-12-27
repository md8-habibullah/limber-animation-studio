import { AmbientLight, Box3, Color, DirectionalLight, type Object3D, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";
import { h } from "./dom";

/** Where a flat view looks from. */
export type Axis = "front" | "side" | "right" | "top";
/** What lies to the right and up in each view, and where its camera stands. */
const FRAMES: Record<Axis, { right: Vector3; up: Vector3; from: Vector3; name: string }> = {
  front: { right: new Vector3(1, 0, 0), up: new Vector3(0, 1, 0), from: new Vector3(0, 0, 1), name: "From the front" },
  side: { right: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0), from: new Vector3(1, 0, 0), name: "From its left" },
  right: { right: new Vector3(0, 0, 1), up: new Vector3(0, 1, 0), from: new Vector3(-1, 0, 0), name: "From its right" },
  top: { right: new Vector3(1, 0, 0), up: new Vector3(0, 0, -1), from: new Vector3(0, 1, 0), name: "From above" },
};

const SVG = "http://www.w3.org/2000/svg";
export const draw = (tag: string, props: Record<string, string | number>): SVGElement => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, String(v));
  return el;
};

export interface Dot {
  readonly id: string;
  readonly label: string;
  readonly at: Vector3;
  /** Extra classes, such as `small` or `doubt`. */
  readonly look?: string;
}
interface Pane {
  axis: Axis;
  readonly element: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly map: SVGSVGElement;
  readonly lines: SVGElement;
  readonly dots: SVGElement;
  readonly name: HTMLElement;
  /** The place in its middle, and how much of the model it shows from bottom to top, in metres. */
  readonly middle: Vector3;
  tall: number;
  /** Whether it shows everything, however wide its window gets. */
  fits: boolean;
}

/**
 * Flat pictures of a model side by side, with lines and dots over them. The wheel zooms at the pointer,
 * dragging the background moves the picture, and a double click shows everything again.
 */
export class BodyView {
  readonly element = h("div", { class: "rig-pictures" });
  private readonly scene = new Scene();
  private readonly renderer: WebGLRenderer;
  private readonly lamp = new DirectionalLight("white", 1.7);
  private readonly panes: Pane[];
  private readonly shown = new Map<string, SVGElement[]>();
  private readonly watch: ResizeObserver;
  private home: { middle: Vector3; tall: number; wide: Vector3 };
  private waiting = 0;
  private lines: readonly (readonly Vector3[])[] = [];
  private dots: readonly Dot[] = [];

  /** Called while a dot is dragged or moved with the arrow keys, with the way it went. */
  onmove: ((id: string, to: Vector3, by: Vector3, axis: Axis) => void) | null = null;
  /** Called once a drag begins, for undo. */
  onstart: ((id: string) => void) | null = null;
  ondone: ((id: string) => void) | null = null;
  onpick: ((id: string) => void) | null = null;
  onname: ((dot: Dot) => void) | null = null;

  constructor(axes: readonly Axis[], private readonly drags: boolean) {
    this.renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.scene.background = new Color("#4b5259");
    this.scene.add(new AmbientLight("white", 0.9), this.lamp);
    this.home = { middle: new Vector3(0, 1, 0), tall: 2, wide: new Vector3(1, 2, 1) };
    this.panes = axes.map((axis) => this.pane(axis));
    this.element.append(...this.panes.map((p) => p.element));
    this.watch = new ResizeObserver(() => this.redraw());
    for (const p of this.panes) this.watch.observe(p.element);
  }

  close(): void {
    this.watch.disconnect();
    cancelAnimationFrame(this.waiting);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /** Shows a model that stands on the floor, `tall` metres high. */
  show(things: readonly Object3D[], tall: number): void {
    this.scene.clear();
    this.scene.add(new AmbientLight("white", 0.9), this.lamp, ...things);
    const box = new Box3();
    for (const t of things) box.expandByObject(t);
    const wide = box.isEmpty() ? new Vector3(tall, tall, tall) : box.getSize(new Vector3());
    this.home = { middle: new Vector3(0, tall / 2, 0).setX(box.isEmpty() ? 0 : (box.min.x + box.max.x) / 2).setZ(box.isEmpty() ? 0 : (box.min.z + box.max.z) / 2), tall: tall * 1.1, wide };
    this.whole();
  }
  whole(): void {
    const { x, z } = this.home.wide;
    const front = Math.min(Math.max(x / Math.max(x + z, 1e-9), 0.5), 0.66);
    this.panes.forEach((p, n) => {
      p.element.style.flexGrow = String(n ? 1 - front : front); p.middle.copy(this.home.middle); p.fits = true; p.axis = n ? "side" : "front"; });
    this.redraw();
  }
  /** Looks closely at something flat, such as a hand, from the two sides that show it best. `side` is the one free of the body. */
  closer(at: Vector3, size: number, flat: Vector3, side: "side" | "right"): void {
    const tall = size * Math.max(1, this.element.clientHeight / Math.max(this.element.clientWidth / this.panes.length, 1));
    const order = (["front", side, "top"] as const).map((axis) => ({ axis, sees: Math.abs(FRAMES[axis].from.dot(flat)) })).sort((a, b) => b.sees - a.sees);
    this.panes.forEach((p, n) => { p.axis = order[n]!.axis; p.middle.copy(at); p.tall = tall; p.fits = false; p.element.style.flexGrow = "1"; });
    this.redraw();
  }

  set(lines: readonly (readonly Vector3[])[], dots: readonly Dot[]): void {
    this.lines = lines;
    const same = dots.length === this.dots.length && dots.every((d, i) => d.id === this.dots[i]!.id);
    this.dots = dots;
    if (!same) this.remake();
    this.place();
  }

  private pane(axis: Axis): Pane {
    const canvas = h("canvas", { "aria-hidden": "true" });
    const map = draw("svg", {}) as SVGSVGElement;
    const [lines, dots] = [draw("g", { class: "rig-bones" }), draw("g", {})];
    map.append(lines, dots);
    const name = h("span", { class: "rig-side" });
    const p: Pane = { axis, canvas, map, lines, dots, name, element: h("div", { class: "rig-picture" }, canvas, map, name), middle: this.home.middle.clone(), tall: this.home.tall, fits: true };
    let grab: { x: number; y: number } | null = null;
    map.addEventListener("pointerdown", (e) => { if ((e.target as Element).tagName === "circle") return; grab = { x: e.clientX, y: e.clientY }; map.setPointerCapture(e.pointerId); });
    map.addEventListener("pointermove", (e) => {
      if (!grab) return;
      const by = p.tall / map.clientHeight;
      this.slide(p, -(e.clientX - grab.x) * by, (e.clientY - grab.y) * by);
      grab = { x: e.clientX, y: e.clientY };
    });
    for (const end of ["pointerup", "pointercancel"]) map.addEventListener(end, () => { grab = null; });
    map.addEventListener("dblclick", () => this.whole());
    map.addEventListener("wheel", (e) => {
      e.preventDefault();
      p.fits = false;
      const was = this.pointIn(p, e);
      p.tall = Math.min(Math.max(p.tall * Math.exp(e.deltaY * 0.0015), this.home.tall * 0.03), this.home.tall * 3);
      this.box(p);
      const now = this.pointIn(p, e);
      this.slide(p, was.x - now.x, was.y - now.y);
    }, { passive: false });
    return p;
  }
  private slide(p: Pane, right: number, up: number): void {
    const f = FRAMES[p.axis];
    p.middle.addScaledVector(f.right, right).addScaledVector(f.up, up);
    this.redraw();
  }

  /** Where the pointer is in a view, in metres to the right and up. */
  private pointIn(p: Pane, e: MouseEvent): { x: number; y: number } {
    const box = p.map.getBoundingClientRect();
    const by = p.tall / box.height;
    const f = FRAMES[p.axis];
    return { x: p.middle.dot(f.right) + (e.clientX - box.left - box.width / 2) * by, y: p.middle.dot(f.up) - (e.clientY - box.top - box.height / 2) * by };
  }
  private box(p: Pane): number {
    const f = FRAMES[p.axis];
    const wide = (p.tall * p.map.clientWidth) / Math.max(p.map.clientHeight, 1);
    p.map.setAttribute("viewBox", `${p.middle.dot(f.right) - wide / 2} ${-p.middle.dot(f.up) - p.tall / 2} ${wide} ${p.tall}`);
    return wide;
  }

  private remake(): void {
    this.shown.clear();
    for (const p of this.panes) p.dots.replaceChildren(...this.dots.map((d) => {
      const dot = draw("circle", { tabindex: 0, role: "button", "aria-label": d.label });
      const title = draw("title", {});
      title.textContent = d.label;
      dot.append(title);
      const now = () => this.dots.find((x) => x.id === d.id)!;
      const go = (right: number, up: number) => {
        const f = FRAMES[p.axis];
        const by = new Vector3().addScaledVector(f.right, right).addScaledVector(f.up, up);
        this.onmove?.(d.id, now().at.clone().add(by), by, p.axis);
      };
      let held: { x: number; y: number } | null = null;
      dot.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        (dot as SVGElement & HTMLElement).focus();
        this.onpick?.(d.id);
        if (!this.drags) return;
        // The dot keeps its place under the pointer instead of jumping to it.
        const at = this.pointIn(p, e);
        const f = FRAMES[p.axis];
        held = { x: at.x - now().at.dot(f.right), y: at.y - now().at.dot(f.up) };
        dot.setPointerCapture(e.pointerId);
        this.onstart?.(d.id);
      });
      dot.addEventListener("pointermove", (e) => {
        if (!held) return;
        const at = this.pointIn(p, e);
        const f = FRAMES[p.axis];
        go(at.x - held.x - now().at.dot(f.right), at.y - held.y - now().at.dot(f.up));
      });
      for (const end of ["pointerup", "pointercancel"]) dot.addEventListener(end, () => { if (held) { held = null; this.ondone?.(d.id); } });
      dot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.onpick?.(d.id); return; }
        const [x, y] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key] ?? [0, 0];
        if (!this.drags || (!x && !y)) return;
        e.preventDefault();
        const step = p.tall * (e.shiftKey ? 0.02 : 0.004);
        this.onstart?.(d.id);
        go(x * step, y * step);
        this.ondone?.(d.id);
      });
      for (const on of ["pointerenter", "focus"]) dot.addEventListener(on, () => this.onname?.(now()));
      const all = this.shown.get(d.id) ?? [];
      all.push(dot);
      this.shown.set(d.id, all);
      return dot;
    }));
  }

  private place(): void {
    this.panes.forEach((p, n) => {
      const f = FRAMES[p.axis];
      p.lines.replaceChildren(...this.lines.map((l) => draw("polyline", { points: l.map((v) => `${v.dot(f.right)},${-v.dot(f.up)}`).join(" ") })));
      for (const d of this.dots) {
        const dot = this.shown.get(d.id)![n]!;
        dot.setAttribute("cx", String(d.at.dot(f.right)));
        dot.setAttribute("cy", String(-d.at.dot(f.up)));
        dot.setAttribute("r", String(p.tall * (d.look?.includes("small") ? 0.0065 : 0.0095)));
        dot.setAttribute("class", d.look ?? "");
      }
      p.name.textContent = f.name;
    });
  }

  redraw(): void {
    if (this.waiting) return;
    this.waiting = requestAnimationFrame(() => {
      this.waiting = 0;
      const sharp = Math.min(devicePixelRatio, 2);
      for (const p of this.panes) {
        const [w, t] = [Math.round(p.element.clientWidth * sharp), Math.round(p.element.clientHeight * sharp)];
        if (!w || !t) continue;
        const f = FRAMES[p.axis];
        if (p.fits) p.tall = Math.max(this.home.tall, (Math.abs(this.home.wide.dot(f.right)) * 1.06 * t) / w);
        const wide = this.box(p);
        this.renderer.setSize(w, t, false);
        const camera = new OrthographicCamera(-wide / 2, wide / 2, p.tall / 2, -p.tall / 2, 0.01, 200);
        camera.up.copy(f.up);
        camera.position.copy(p.middle).addScaledVector(f.from, 100);
        camera.lookAt(p.middle);
        this.lamp.position.copy(f.from).multiplyScalar(6).addScaledVector(f.up, 4).addScaledVector(f.right, 2);
        this.renderer.render(this.scene, camera);
        [p.canvas.width, p.canvas.height] = [w, t];
        p.canvas.getContext("2d")!.drawImage(this.renderer.domElement, 0, 0);
      }
      this.place();
    });
  }
}
