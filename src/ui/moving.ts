import { AmbientLight, Color, DirectionalLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { clone as cloneModel } from "three/addons/utils/SkeletonUtils.js";
import { type Motion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import { readRig } from "../core/rig";
import { h } from "./dom";
import type { Studio } from "./studio";

const [WIDE, TALL] = [176, 208];
const still = matchMedia("(prefers-reduced-motion: reduce)");

/** The small moving picture beside an animation in a list, with the character on the stage doing it. */
export class Moving {
  private readonly canvas = h("canvas", { width: WIDE * 2, height: TALL * 2 });
  private readonly box = h("div", { class: "moving", "aria-hidden": "true" }, this.canvas);
  private tools: { renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera } | null = null;
  private body: { of: unknown; pose: Pose; apply: (p: Pose) => void; tall: number; drop: () => void } | null = null;
  private readonly read = new Map<string, Motion>();
  private wait = 0;
  private rest = 0;
  private ticking = 0;

  constructor(private readonly studio: Studio) {
    this.box.popover = "manual";
    document.body.append(this.box);
    studio.on("character", () => this.read.clear());
  }

  /** Shows it beside a row as long as the pointer or the keyboard is on it. */
  attach(row: HTMLElement, id: string, read: () => Motion): void {
    const on = () => { clearTimeout(this.wait); this.wait = window.setTimeout(() => this.show(row, id, read), 180); };
    row.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") on(); });
    row.addEventListener("focus", () => { if (row.matches(":focus-visible")) on(); });
    for (const end of ["pointerleave", "blur", "dragstart"]) row.addEventListener(end, () => this.hide());
  }
  hide(): void {
    clearTimeout(this.wait);
    cancelAnimationFrame(this.ticking);
    if (this.box.matches(":popover-open")) this.box.hidePopover();
    // It gives its memory back when nobody has looked for a while.
    clearTimeout(this.rest);
    this.rest = window.setTimeout(() => { this.body?.drop(); this.body = null; this.tools?.renderer.dispose(); this.tools?.renderer.forceContextLoss(); this.tools = null; this.canvas.replaceWith(this.canvas.cloneNode() as HTMLCanvasElement); Object.assign(this, { canvas: this.box.firstChild }); }, 30_000);
  }
  private show(row: HTMLElement, id: string, read: () => Motion): void {
    if (!row.isConnected) return;
    clearTimeout(this.rest);
    let motion = this.read.get(id);
    try { motion ??= read(); } catch { return; }
    this.read.set(id, motion);
    if (this.read.size > 12) this.read.delete(this.read.keys().next().value!);
    const { source, model } = this.studio.character;
    this.tools ??= this.setUp();
    const { renderer, scene, camera } = this.tools;
    if (this.body?.of !== this.studio.character) {
      this.body?.drop();
      const twin = cloneModel(model);
      twin.traverse((o) => { o.frustumCulled = false; });
      const own = readRig(twin);
      const pose = new Pose(source.rig);
      scene.add(twin);
      const head = Math.max(...source.rig.bones.map((_, i) => pose.getWorldPos(i).y));
      this.body = { of: this.studio.character, pose, apply: (p) => p.applyTo(own), tall: Math.max(head, 0.2), drop: () => twin.removeFromParent() };
    }
    const { pose, apply, tall } = this.body;
    const hips = this.studio.body.need("pelvis");
    const at = new Vector3();
    const from = performance.now();
    const paint = (time: number) => {
      const f = still.matches ? motion.frames / 2 : (((time - from) / 1000) * motion.fps) % Math.max(1, motion.frames - 1);
      sampleMotion(motion, f, pose);
      apply(pose);
      pose.getWorldPos(hips, at);
      camera.position.set(at.x + tall * 1.5, tall * 0.8, at.z + tall * 2.6);
      camera.lookAt(at.x, tall * 0.52, at.z);
      renderer.render(scene, camera);
      if (!still.matches) this.ticking = requestAnimationFrame(paint);
    };
    cancelAnimationFrame(this.ticking);
    paint(from);
    if (!this.box.matches(":popover-open")) this.box.showPopover();
    const r = row.getBoundingClientRect();
    const right = r.right + WIDE + 18 < innerWidth;
    this.box.style.left = `${right ? r.right + 8 : r.left - WIDE - 12}px`;
    this.box.style.top = `${Math.min(innerHeight - TALL - 10, Math.max(6, r.top + r.height / 2 - TALL / 2))}px`;
  }
  private setUp() {
    const renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "low-power" });
    renderer.setSize(WIDE * 2, TALL * 2, false);
    const scene = new Scene();
    scene.background = new Color("#4b5259");
    const sun = new DirectionalLight("white", 2.2);
    sun.position.set(2, 4, 5);
    scene.add(new AmbientLight("white", 1.1), sun);
    return { renderer, scene, camera: new PerspectiveCamera(26, WIDE / TALL, 0.05, 100) };
  }
}
