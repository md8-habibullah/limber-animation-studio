import {
  ArrowHelper, Box3, Color, DirectionalLight, GridHelper, Group, HemisphereLight, Mesh, MeshBasicMaterial, Object3D,
  type Material, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, Scene, ShadowMaterial, type SkinnedMesh, type Texture, Vector2, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { clone as cloneModel } from "three/addons/utils/SkeletonUtils.js";
import { standing } from "../core/blend";
import type { Side } from "../core/humanoid";
import { type Limb, solveLimb } from "../core/ik";
import { type Motion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import { readRig, type RigSource } from "../core/rig";
import { keyStyle } from "../commands/keys";
import { desktop } from "./computer";
import { h } from "./dom";
import { posable } from "./picking";
import { settings } from "./settings";
import type { Studio } from "./studio";

const BLUE = "#7fb8da";
const RED = "#e0523f";

export type DrawStyle = "full" | "clay" | "glass" | "wire" | "dark";
/** The point a turn of the whole body goes round. */
export type Pivot = "joint" | "floor" | "foot_l" | "foot_r" | "head";
interface Mover { object: Object3D; turn: boolean; /** Makes it bigger or smaller instead. */ size?: boolean; during?: () => void; done: () => void }

/** One picture of the stage with its own camera and handles. The first is the free one, and is always there. */
interface Pane {
  readonly side: "free" | "top" | "front" | "side";
  readonly camera: PerspectiveCamera | OrthographicCamera;
  readonly orbit: OrbitControls;
  readonly gizmo: TransformControls;
  readonly marks: HTMLCanvasElement;
  /** Where it lies on the stage, in pixels from the top left. */
  box: { x: number; y: number; w: number; h: number };
  hover: number;
}
const SIDES: Readonly<Record<Exclude<Pane["side"], "free">, readonly [way: Vector3, up: Vector3, name: string]>> = {
  top: [new Vector3(0, 1, 0), new Vector3(0, 0, -1), "From above"], front: [new Vector3(0, 0, 1), new Vector3(0, 1, 0), "From the front"], side: [new Vector3(1, 0, 0), new Vector3(0, 1, 0), "From its left"],
};
const AXES = ["X", "Y", "Z"] as const;
const DEG = 180 / Math.PI;

export class Viewport {
  private readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(35, 1, 0.05, 200);
  private readonly panes: Pane[] = [];
  private readonly proxy = new Object3D();
  private readonly sun = new DirectionalLight("#fff4e2", 2.6);
  private readonly hip = new Vector3();
  /** How big the one on the stage is, as a part of a person. */
  private size = 1;
  private pose!: Pose;
  private start!: Pose;
  private grabbing = false;
  /** Where the button went down and where the pointer is now. */
  private from = { x: 0, y: 0 };
  private to = { x: 0, y: 0 };
  private dirty = true;
  private before = performance.now();
  private arrow: ArrowHelper | null = null;
  private mode: "rotate" | "translate" = "rotate";
  fingers = false;
  drawStyle: DrawStyle = "full";
  /** Draws the skeleton through the body. */
  bones = false;
  pivot: Pivot = "joint";
  /** Set while a turn or a move is typed, or follows the mouse without a button held. */
  private typed: { axis: 0 | 1 | 2 | null; text: string; from: { x: number; y: number } | null; by: number; off: Vector3; on: unknown; frame: number } | null = null;
  private boxing: { x: number; y: number; to: { x: number; y: number } } | "ready" | null = null;
  /** Shows what is typed. */
  private readonly told = h("p", { class: "typed", hidden: true });
  /** A right-click, with the joint under it or -1. */
  onmenu: ((e: PointerEvent, bone: number) => void) | null = null;

  /** A pose from outside the timeline, shown while someone steers him. `frame` times the others. */
  live: { pose: Pose; frame: number } | null = null;
  /** Called on every screen refresh with the seconds since the last. */
  onTick: ((seconds: number) => void) | null = null;
  cameraMode: "free" | "shoulder" | "eyes" = "free";
  /** Draws where the picked joints go, and how he stood a little before and after. */
  showPath = false;
  ghostGap = 0;
  ghostCount = 1;
  /** Ghosts stand on the keys instead of a fixed number of frames away. */
  ghostKeys = false;
  private readonly paths = new Map<number, { motion: Motion; layers: unknown; points: Vector3[] }>();
  private ghosts: { group: Group; source: RigSource; pose: Pose; side: number }[] = [];

  /** Set while a scene is being laid out: the joints hide and the floor view stops following him. */
  layout: { ratio: number; pick: (ray: Raycaster) => void } | null = null;
  /** Something other than a joint for the gizmo to move over the floor or turn. */
  private mover: Mover | null = null;
  /** Degrees the picture is tipped. */
  roll = 0;
  private performers: { model: Object3D; source: RigSource; motion: Motion; pose: Pose }[] = [];
  private readonly ground: Object3D[] = [];
  readonly grid = new GridHelper(60, 60, "#98a2a9", "#727c84");
  private readonly shade = new Mesh(new PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new ShadowMaterial({ opacity: 0.28 }));
  readonly land = new Mesh(new PlaneGeometry(700, 700).rotateX(-Math.PI / 2), new MeshBasicMaterial());
  /** Things that belong to a scene. Hidden when a sheet of the character alone is drawn. */
  readonly extras = new Group();

  constructor(private readonly host: HTMLElement, private readonly studio: Studio) {
    try {
      this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    } catch (cause) {
      throw new Error(desktop ? "It found no 3D graphics on this computer. Install the newest driver of the graphics card, restart the computer, and open Limber again. A virtual or remote computer may have none at all." : "This browser has 3D graphics turned off. Turn on hardware acceleration in its settings, then reload this page.", { cause });
    }
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor("#4b5259"); // Seen while pictures without a background are drawn.
    this.renderer.shadowMap.enabled = true;
    host.append(this.renderer.domElement, this.told);

    this.scene.background = new Color("#4b5259");
    this.scene.add(new HemisphereLight("#eef4f8", "#5b5f58", 1.7), this.sun, this.sun.target, this.proxy, this.extras);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 1, far: 14 });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.shade.receiveShadow = true;
    this.shade.position.y = -0.002;
    this.grid.position.y = -0.004;
    this.land.position.y = -0.006;
    this.land.visible = false;
    this.scene.add(this.grid, this.shade, this.land);
    this.ground.push(this.grid, this.shade, this.land);

    this.camera.position.set(1.9, 1.5, 3.9);
    this.panes.push(this.makePane("free", this.camera));
    this.orbit.target.set(0, 0.95, 0);
    this.orbit.update();
    // Before the handles hear of it, so that Ctrl works while they are dragged.
    host.addEventListener("pointermove", (e) => this.step(e.ctrlKey), true);
    addEventListener("keydown", (e) => this.hearTyping(e), true);
    addEventListener("pointermove", (e) => this.followMouse(e));
    host.addEventListener("pointerdown", (e) => { this.from = this.to = { x: e.clientX, y: e.clientY }; }, true);
    host.addEventListener("pointermove", (e) => { this.to = { x: e.clientX, y: e.clientY }; }, true);
    host.addEventListener("pointerdown", (e) => { if (!this.typed) return; e.stopPropagation(); e.preventDefault(); this.endTyping(e.button === 0); }, true);
    this.dress();
    studio.on("character", () => { this.dropTyping(); this.dress(); });
    studio.on(["motion", "frame", "selection", "mask", "paint", "settings"], () => {
      // A turn that is being typed belongs to the frame and the work it began on.
      if (this.typed && (this.typed.on !== studio.now || this.typed.frame !== Math.round(studio.frame))) this.dropTyping();
      this.place();
      this.redraw();
    });
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    requestAnimationFrame(this.tick);
  }

  redraw(): void { this.dirty = true; }
  private get main(): Pane { return this.panes[0]!; }
  private get orbit(): OrbitControls { return this.main.orbit; }
  private get marks(): HTMLCanvasElement { return this.main.marks; }

  private makePane(side: Pane["side"], camera: Pane["camera"]): Pane {
    const marks = h("canvas", { class: "marks" });
    this.host.append(marks);
    const orbit = new OrbitControls(camera, marks);
    orbit.enableRotate = side === "free";
    orbit.addEventListener("change", () => this.redraw());
    const gizmo = new TransformControls(camera, marks);
    gizmo.setSize(0.75);
    gizmo.setSpace("local");
    this.scene.add(gizmo.getHelper());
    const pane: Pane = { side, camera, orbit, gizmo, marks, box: { x: 0, y: 0, w: 1, h: 1 }, hover: -1 };
    gizmo.addEventListener("change", () => this.redraw());
    gizmo.addEventListener("dragging-changed", (e) => (e.value ? this.grab() : this.release()));
    gizmo.addEventListener("objectChange", () => this.drag(pane));
    this.listenForPicks(pane);
    return pane;
  }
  get four(): boolean { return this.panes.length > 1; }
  /** Shows the character from above, the front and the side beside the free view. */
  setFour(on: boolean): void {
    if (on === this.four) return;
    if (!on) for (const p of this.panes.splice(1)) { p.gizmo.detach(); p.gizmo.getHelper().removeFromParent(); p.gizmo.dispose(); p.orbit.dispose(); p.marks.remove(); }
    else for (const side of ["top", "front", "side"] as const) {
      const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 60);
      camera.up.copy(SIDES[side][1]);
      this.panes.push(this.makePane(side, camera));
      this.aimFlat(this.panes.at(-1)!);
    }
    this.resize();
    this.place();
  }
  /** Puts a flat view where all of him is in it. */
  private aimFlat(pane: Pane, at = this.hip.clone().setY(0.9 * this.size), tall = 2.2 * this.size): void {
    if (pane.side === "free") return;
    const camera = pane.camera as OrthographicCamera;
    Object.assign(camera, { top: tall / 2, bottom: -tall / 2, zoom: 1 });
    camera.position.copy(at).addScaledVector(SIDES[pane.side][0], 20);
    pane.orbit.target.copy(at);
    this.shapeFlat(pane);
    pane.orbit.update();
  }
  private shapeFlat({ camera, box }: Pane): void {
    if (!(camera instanceof OrthographicCamera)) return;
    const half = (camera.top * box.w) / box.h;
    Object.assign(camera, { left: -half, right: half });
    camera.updateProjectionMatrix();
  }
  /** Turns and moves go in steps, or do not when `other` says the opposite for now. */
  private step(other = false): void {
    const { snap, turnStep, moveStep } = settings();
    const on = snap !== other;
    for (const { gizmo } of this.panes) {
      gizmo.setRotationSnap(on ? turnStep / DEG : null);
      gizmo.setTranslationSnap(on ? moveStep / 100 : null);
    }
  }

  get moving(): boolean { return this.mode === "translate"; }

  /** Turns laying out a scene on or off. */
  setLayout(layout: Viewport["layout"]): void {
    this.layout = layout;
    const reach = layout ? 9 : 2.5;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, far: layout ? 30 : 14 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.mapSize.setScalar(layout ? 2048 : 1024);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    if (!layout) { this.setMover(null); this.roll = 0; this.setLens(35); }
    this.place();
    this.redraw();
  }
  setMover(mover: Viewport["mover"]): void {
    // A handle that stands for something else is only in the scene while it is used.
    if (this.mover?.object.parent === this.scene) this.mover.object.removeFromParent();
    if (mover && !mover.object.parent) this.scene.add(mover.object);
    this.mover = mover;
    this.place();
    this.redraw();
  }
  get ratio(): number { return this.main.box.w / this.main.box.h; }
  drawNow(): void { this.dirty = false; this.draw(); }
  setGhosts(gap: number): void {
    this.ghostGap = gap;
    for (const g of this.ghosts) g.group.removeFromParent();
    this.ghosts = !gap ? [] : Array.from({ length: this.ghostCount }, (_, n) => [-n - 1, n + 1]).flat().map((side) => {
      const group = cloneModel(this.studio.character.model) as Group;
      const mist = new MeshBasicMaterial({ color: side < 0 ? RED : BLUE, transparent: true, opacity: 0.26 / Math.abs(side) ** 0.7, depthWrite: false });
      group.traverse((o) => { const m = o as Mesh; if (m.isMesh) { m.material = mist; m.castShadow = false; } });
      this.scene.add(group);
      return { group, source: readRig(group), pose: new Pose(this.studio.rig), side };
    });
    this.redraw();
  }
  get lens(): number { return this.camera.fov; }
  setLens(degrees: number): void {
    this.camera.fov = degrees;
    this.camera.updateProjectionMatrix();
    this.redraw();
  }
  look(): { position: Vector3; target: Vector3 } {
    return { position: this.camera.position.clone(), target: this.orbit.target.clone() };
  }
  lookFrom(position: Vector3, target: Vector3): void {
    this.camera.position.copy(position);
    this.orbit.target.copy(target);
    this.orbit.update();
    this.redraw();
  }
  /** The part of the view a picture of this shape takes in. */
  private frame(ratio: number): { x: number; y: number; w: number; h: number } {
    const { w, h: t } = this.main.box;
    const wide = Math.min(w - 32, (t - 32) * ratio);
    return { x: (w - wide) / 2, y: (t - wide / ratio) / 2, w: wide, h: wide / ratio };
  }
  /** Height of the picture in degrees, for a frame of this shape. */
  frameLens(ratio: number, lens = this.camera.fov): number {
    return (Math.atan(Math.tan((lens * Math.PI) / 360) * (this.frame(ratio).h / this.main.box.h)) * 360) / Math.PI;
  }
  /** A camera that sees just what is inside the frame. */
  shotCamera(ratio: number, whole = false): PerspectiveCamera {
    const camera = new PerspectiveCamera(whole ? this.camera.fov : this.frameLens(ratio), ratio, 0.05, 400);
    camera.position.copy(this.camera.position);
    camera.quaternion.copy(this.camera.quaternion);
    camera.rotateZ(this.roll * (Math.PI / 180));
    camera.updateMatrixWorld();
    return camera;
  }
  /** What is behind the scene, and the color of the ground, or null for the plain grid. */
  setBackdrop(sky: Texture | Color | null, ground: string | null): void {
    this.scene.background = sky ?? new Color("#4b5259");
    this.grid.visible = !sky;
    this.land.visible = Boolean(ground);
    if (ground) (this.land.material as MeshBasicMaterial).color.set(ground);
    this.redraw();
  }
  /** Puts the current pose on the model, for whoever draws it next. */
  settle(): Pose {
    this.pose.applyTo(this.studio.character.source);
    this.studio.character.model.updateMatrixWorld(true);
    return this.pose;
  }

  /** Other characters on the stage, each playing its own animation beside the main one. */
  setPerformers(motions: readonly Motion[]): void {
    for (const p of this.performers) p.model.removeFromParent();
    this.performers = motions.map((motion) => {
      const model = cloneModel(this.studio.character.model);
      this.scene.add(model);
      return { model, source: readRig(model), motion, pose: new Pose(this.studio.rig) };
    });
    this.redraw();
  }

  setCamera(mode: Viewport["cameraMode"]): void {
    if (mode === this.cameraMode) return;
    this.cameraMode = mode;
    this.orbit.enabled = mode === "free";
    this.camera.fov = { free: 35, shoulder: 50, eyes: 75 }[mode];
    this.camera.updateProjectionMatrix();
    if (mode === "free") {
      this.stepBack();
    }
    this.redraw();
  }
  /** Puts the free camera where all of him is in view. */
  private stepBack(): void {
    this.camera.position.copy(this.hip).add(new Vector3(1.9, 1.35, 3.9).multiplyScalar(this.size));
    this.orbit.target.copy(this.hip).setY(0.95 * this.size);
    this.orbit.update();
  }
  /** Looks at him from one side, or from the other when it does already. */
  lookFromSide(side: "front" | "side" | "top" | "start"): void {
    if (this.cameraMode !== "free") return;
    if (side === "start") { this.stepBack(); for (const p of this.panes) this.aimFlat(p); this.redraw(); return; }
    const { body } = this.studio;
    const { yaw } = standing(body, this.pose);
    const way = { front: new Vector3(0, 0.06, 1), side: new Vector3(1, 0.06, 0), top: new Vector3(0, 1, 0.001) }[side].normalize().applyAxisAngle(new Vector3(0, 1, 0), yaw);
    const middle = this.hip.clone().setY(0.92 * this.size);
    const now = this.camera.position.clone().sub(this.orbit.target).normalize();
    if (side !== "top" && now.dot(way) > 0.995) { way.x *= -1; way.z *= -1; }
    this.lookFrom(middle.clone().addScaledVector(way, 4.2 * this.size), middle);
  }
  /** Brings the picked joints close, or all of him when none is picked. */
  lookAtPicked(): void {
    const { picked } = this.studio;
    if (!picked.size || this.cameraMode !== "free") { this.lookFromSide("start"); return; }
    const spots = [...picked].map((b) => this.pose.getWorldPos(b));
    const middle = spots.reduce((a, b) => a.add(b), new Vector3()).divideScalar(spots.length);
    const wide = Math.max(0.45 * this.size, ...spots.map((p) => p.distanceTo(middle) * 2.4));
    const way = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.lookFrom(middle.clone().addScaledVector(way, (wide / Math.tan((this.camera.fov / 2) / DEG)) * 1.15), middle);
    for (const p of this.panes) this.aimFlat(p, middle, wide * 1.8);
    this.redraw();
  }
  /** Comes so close that an expression can be judged, wherever the head looks. */
  lookAtFace(): void {
    const { body, rig } = this.studio;
    const head = body.need("head");
    const front = new Vector3(0, 0, 1).applyQuaternion(this.pose.getWorldRot(head).multiply(new Pose(rig).getWorldRot(head).invert()));
    const face = this.pose.getWorldPos(head).add(new Vector3(0, 0.08 * this.size, 0));
    this.lookFrom(face.clone().addScaledVector(front, 1.1 * this.size).add(new Vector3(0, 0.03 * this.size, 0)), face);
    this.redraw();
  }
  /** The way the camera looks, flat on the floor. */
  lookingAlong(): Vector3 {
    return this.camera.getWorldDirection(new Vector3()).setY(0).normalize();
  }

  private get helpers(): Object3D[] { return this.panes.map((p) => p.gizmo.getHelper()); }
  /** Lets something else use the view for a moment. Gives back what puts it as it was. */
  borrow(): () => void {
    const { position, target } = this.look();
    const { roll, scene, camera: { fov } } = this;
    const { background } = scene;
    const color = (this.land.material as MeshBasicMaterial).color.clone();
    const shown = [this.grid, this.land, this.extras].map((o) => [o, o.visible] as const);
    return () => {
      if (scene.background !== background) (scene.background as Texture | null)?.dispose?.();
      scene.background = background;
      (this.land.material as MeshBasicMaterial).color.copy(color);
      for (const [o, on] of shown) o.visible = on;
      this.roll = roll;
      this.setLens(fov);
      this.lookFrom(position, target);
    };
  }

  /** Leaves only the character and the light, for pictures with a clear background. Returns what puts the rest back. */
  clearStage(at: Vector3): () => void {
    const hidden = [...this.ground, ...this.helpers, ...(this.arrow ? [this.arrow] : []), ...this.performers.map((p) => p.model), ...this.ghosts.map((g) => g.group), this.extras].filter((o) => o.visible);
    const { background } = this.scene;
    for (const o of hidden) o.visible = false;
    this.scene.background = null;
    this.lightAt(at);
    return () => {
      for (const o of hidden) o.visible = true;
      this.scene.background = background;
      this.redraw();
    };
  }

  /** Takes away everything but the character, the light and the floor grid. `scene` leaves the others and the backdrop. */
  clearTools(scene = false): () => void {
    const hidden = [...this.helpers, ...(this.arrow ? [this.arrow] : []), ...this.ghosts.map((g) => g.group), ...(scene ? [] : [...this.performers.map((p) => p.model), this.extras, this.land])].filter((o) => o.visible);
    const { background } = this.scene;
    const grid = this.grid.visible;
    for (const o of hidden) o.visible = false;
    if (!scene) { this.grid.visible = true; this.scene.background = new Color("#4b5259"); }
    return () => {
      for (const o of hidden) o.visible = true;
      this.grid.visible = grid;
      this.scene.background = background;
      this.redraw();
    };
  }
  /** Lets the sun shine on someone who stands here. */
  lightAt(place: Vector3): void {
    this.sun.position.copy(place).add(new Vector3(2.5, 5, 3));
    this.sun.target.position.copy(place);
  }

  /** Takes away the backdrop, the grid and the tools, and the shadows on the floor too when `bare`. */
  clearScene(bare: boolean): () => void {
    const hidden = [this.grid, ...this.helpers, ...this.ghosts.map((g) => g.group), ...(bare ? [this.shade] : [])].filter((o) => o.visible);
    const { background } = this.scene;
    for (const o of hidden) o.visible = false;
    this.scene.background = null;
    return () => {
      for (const o of hidden) o.visible = true;
      this.scene.background = background;
      this.redraw();
    };
  }
  /** The nearest and furthest that anything in the scene is from a point. */
  reach(from: Vector3): [number, number] {
    const box = new Box3().setFromObject(this.extras);
    if (this.studio.character.model.visible) this.studio.rig.bones.forEach((_, i) => box.expandByPoint(this.pose.getWorldPos(i)));
    box.expandByScalar(0.3);
    const far = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => from.distanceTo(new Vector3(n & 1 ? box.min.x : box.max.x, n & 2 ? box.min.y : box.max.y, n & 4 ? box.min.z : box.max.z))));
    return [box.distanceToPoint(from), far];
  }

  /** Shows which way a push goes, or hides the arrow. */
  showPush(bone: number, direction: Vector3 | null, speed = 0): void {
    this.arrow?.removeFromParent();
    this.arrow?.dispose();
    this.arrow = null;
    if (direction && speed > 0) {
      const length = 0.35 + speed * 0.18;
      const to = this.pose.getWorldPos(bone);
      this.arrow = new ArrowHelper(direction, to.addScaledVector(direction, -length - 0.12), length, RED, 0.12, 0.08);
      this.scene.add(this.arrow);
    }
    this.redraw();
  }

  private dressed: Object3D | null = null;
  private dress(): void {
    this.dressed?.removeFromParent();
    const { character, rig } = this.studio;
    this.dressed = character.model;
    character.model.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
    });
    this.scene.add(character.model);
    this.setGhosts(this.ghostGap);
    this.pose = new Pose(rig);
    this.start = new Pose(rig);
    const joints = rig.bones.map((_, i) => this.pose.getWorldPos(i));
    const long = Math.max(...joints.map((j) => j.z)) - Math.min(...joints.map((j) => j.z));
    const high = Math.max(...joints.map((j) => j.y));
    const box = new Box3().setFromObject(character.model);
    // Some have a head as big as their body, which no joint tells.
    const top = box.isEmpty() ? high : Math.min(Math.max(high, box.max.y * 0.9), high * 2.5);
    const size = Math.max(0.15, Math.max(top, long * 0.8) / 1.6);
    if (Math.abs(size / this.size - 1) > 0.25 && this.cameraMode === "free") {
      this.size = size;
      this.stepBack();
    }
    this.place();
    this.redraw();
  }

  private limb(bone: number): Limb | null {
    const { body } = this.studio;
    for (const s of ["l", "r"] as const satisfies readonly Side[])
      for (const l of [body.arm(s), body.leg(s)]) if (l.end === bone) return l;
    return null;
  }
  private canMove(bone: number): boolean {
    const { body } = this.studio;
    return this.limb(bone) !== null || bone === body.find("pelvis") || bone === body.find("root");
  }

  /** The point the handles stand on for a turn of the whole body. */
  private pivotAt(pose: Pose): Vector3 | null {
    const { body, selected } = this.studio;
    if (this.pivot === "joint" || (selected !== body.find("pelvis") && selected !== body.find("root"))) return null;
    if (this.pivot === "floor") return pose.getWorldPos(body.need("pelvis")).setY(0);
    const bone = body.find(this.pivot);
    return bone < 0 ? null : pose.getWorldPos(bone);
  }
  /** Puts the handles on the picked joint. */
  private place(): void {
    if (this.grabbing) return;
    const { studio, mover } = this;
    studio.poseAt(studio.frame, this.pose);
    this.step();
    for (const { gizmo } of this.panes) {
      Object.assign(gizmo, { showX: !mover?.turn, showY: !mover || mover.turn || Boolean(mover.size), showZ: !mover?.turn });
      if (mover) {
        gizmo.setMode(mover.size ? "scale" : mover.turn ? "rotate" : "translate");
        gizmo.setSpace("world");
        gizmo.attach(mover.object);
        continue;
      }
      const show = !this.layout && studio.selected >= 0 && !studio.playing && !studio.preview && !this.live && !this.typed;
      if (!show) { gizmo.detach(); continue; }
      const mode = this.mode === "translate" && this.canMove(studio.selected) ? "translate" : "rotate";
      this.pose.getWorldPos(studio.selected, this.proxy.position);
      this.pose.getWorldRot(studio.selected, this.proxy.quaternion);
      const pivot = mode === "rotate" && this.pivotAt(this.pose);
      if (pivot) this.proxy.position.copy(pivot);
      gizmo.setMode(mode);
      gizmo.setSpace(mode === "rotate" && settings().space === "own" ? "local" : "world");
      gizmo.attach(this.proxy);
    }
  }
  private grab(): void {
    for (const p of this.panes) p.orbit.enabled = false;
    this.grabbing = true;
    this.start.copy(this.pose);
    if (this.mover?.size) this.mover.object.userData.sizeBefore = this.mover.object.scale.x;
  }
  private drag(pane: Pane): void {
    if (!this.grabbing) return;
    const { mover, proxy, studio } = this;
    if (mover) {
      if (mover.size) {
        // One number for all three ways, taken from whichever handle was dragged.
        const { scale, userData } = mover.object;
        const was = userData.sizeBefore as number;
        const by = [scale.x, scale.y, scale.z].reduce((a, b) => (Math.abs(b - was) > Math.abs(a - was) ? b : a), was);
        scale.setScalar(Math.min(10, Math.max(0.1, by)));
      }
      mover.during?.();
      this.redraw();
      return;
    }
    const at = this.start.getWorldPos(studio.selected);
    if (pane.gizmo.mode === "rotate") this.turnPicked(proxy.quaternion.clone().multiply(this.start.getWorldRot(studio.selected).invert()));
    else this.movePicked(proxy.position.clone().sub(at));
    this.redraw();
  }
  /** Turns every picked joint from how it was when the drag began. `turn` is about the world's directions. */
  private turnPicked(turn: Quaternion): void {
    const { studio, pose, start } = this;
    const { picked, selected } = studio;
    pose.copy(start);
    const pivot = this.pivotAt(start);
    if (pivot) {
      const place = start.getWorldPos(selected).sub(pivot).applyQuaternion(turn).add(pivot);
      pose.setWorldRot(selected, start.getWorldRot(selected).premultiply(turn));
      pose.setWorldPos(selected, place);
      return;
    }
    if (picked.size < 2) { pose.setWorldRot(selected, start.getWorldRot(selected).premultiply(turn)); return; }
    if (settings().space === "world") {
      for (const b of [...picked].sort((a, c) => a - c)) pose.setWorldRot(b, pose.getWorldRot(b).premultiply(turn));
      return;
    }
    // Each turns about its own axes by what the first one was turned.
    const was = start.getWorldRot(selected);
    const own = was.clone().invert().multiply(turn).multiply(was);
    for (const b of picked) new Quaternion().fromArray(start.rot, b * 4).multiply(own).normalize().toArray(pose.rot, b * 4);
    pose.update();
  }
  /** Moves every picked hand, foot or the hips from where they were. */
  private movePicked(by: Vector3): void {
    const { studio, pose, start } = this;
    pose.copy(start);
    const pelvis = studio.body.find("pelvis");
    for (const bone of [...studio.picked].filter((b) => this.canMove(b)).sort((a, b) => a - b)) {
      const goal = start.getWorldPos(bone).add(by);
      const limb = this.limb(bone);
      if (limb) { solveLimb(pose, limb, goal); continue; }
      const feet = (["l", "r"] as const).map((s) => studio.body.leg(s));
      const spots = feet.map((l) => pose.getWorldPos(l.end));
      pose.setWorldPos(bone, goal);
      // Moving the hips leaves the feet where they stand; moving the root takes them along.
      if (bone === pelvis) feet.forEach((l, i) => solveLimb(pose, l, spots[i]!));
    }
  }
  private release(): void {
    for (const p of this.panes) p.orbit.enabled = this.cameraMode === "free" || p.side !== "free";
    if (!this.grabbing) return;
    this.grabbing = false;
    if (this.mover) { this.mover.done(); return; }
    // A click on a joint that lies under an arrow or a ring picks it, and changes nothing.
    const far = Math.hypot(this.to.x - this.from.x, this.to.y - this.from.y), under = this.panes.find((p) => p.hover >= 0)?.hover ?? -1;
    if (!far || (far <= 4 && under >= 0 && under !== this.studio.selected)) { this.place(); this.redraw(); return; }
    void this.studio.attempt(() => this.studio.keyPose("Pose", this.pose));
    this.place();
  }

  // Typing a value, and following the mouse without a button held -----------------------------------
  /** Begins to turn or move the picked joints along an axis by a number that is typed. */
  typeAxis(axis: 0 | 1 | 2 | null, follow = false): void {
    const { studio } = this;
    if (this.typed) { this.typed.axis = this.typed.axis === axis ? null : axis; this.showTyped(); return; }
    if (studio.selected < 0 || studio.playing || studio.preview || this.layout || this.live || this.grabbing) return;
    const mouse = this.mouse;
    this.place();
    this.start.copy(this.pose);
    this.grabbing = true;
    this.typed = { axis, text: "", from: follow ? mouse : null, by: 0, off: new Vector3(), on: studio.now, frame: Math.round(studio.frame) };
    for (const { gizmo } of this.panes) gizmo.detach();
    this.showTyped();
  }
  private mouse = { x: 0, y: 0 };
  /** Turns and moves with the mouse alone, as in Blender: a key begins it, a click ends it. */
  setMode(mode: "rotate" | "translate", now = false): void {
    if (this.typed) this.endTyping(false);
    this.mode = mode;
    if (now && keyStyle() === "blender") this.typeAxis(null, true);
    else { this.place(); this.redraw(); }
  }
  private get turnsNow(): boolean { return !(this.mode === "translate" && this.canMove(this.studio.selected)); }
  private hearTyping(e: KeyboardEvent): void {
    const { typed } = this;
    if (!typed || (e.target instanceof Element && e.target.closest("input, textarea, select, dialog"))) return;
    const { turnStep, moveStep } = settings();
    const step = (this.turnsNow ? turnStep : moveStep) / (e.shiftKey ? 5 : 1);
    if (/^[\d.,-]$/.test(e.key) && !e.ctrlKey && !e.altKey) typed.text = e.key === "-" ? (typed.text.startsWith("-") ? typed.text.slice(1) : `-${typed.text}`) : typed.text + e.key.replace(",", ".");
    else if (e.key === "Backspace") typed.text = typed.text.slice(0, -1);
    else if (e.key === "ArrowUp" || e.key === "ArrowRight") typed.text = String(+((Number(typed.text) || 0) + step).toFixed(2));
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") typed.text = String(+((Number(typed.text) || 0) - step).toFixed(2));
    else if (e.key === "Enter" || e.key === " ") this.endTyping(true);
    else if (e.key === "Escape") this.endTyping(false);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (this.typed) this.showTyped();
  }
  private followMouse(e: PointerEvent): void {
    this.mouse = { x: e.clientX, y: e.clientY };
    const { typed } = this;
    if (!typed?.from || typed.text) return;
    const { x: ox, y: oy } = this.marks.getBoundingClientRect();
    const joint = this.onScreen(this.studio.selected, this.start);
    const angle = (p: { x: number; y: number }) => Math.atan2(p.y - oy - joint.y, p.x - ox - joint.x);
    let by = angle(typed.from) - angle(this.mouse);
    if (by > Math.PI) by -= 2 * Math.PI; else if (by < -Math.PI) by += 2 * Math.PI;
    const { snap, turnStep, moveStep } = settings();
    typed.by = by * DEG;
    if (snap !== e.ctrlKey) typed.by = Math.round(typed.by / turnStep) * turnStep;
    const at = this.start.getWorldPos(this.studio.selected);
    const reach = (2 * Math.tan(this.camera.fov / 2 / DEG) * at.distanceTo(this.camera.position)) / this.main.box.h;
    typed.off.set((this.mouse.x - typed.from.x) * reach, -(this.mouse.y - typed.from.y) * reach, 0).applyQuaternion(this.camera.quaternion);
    if (snap !== e.ctrlKey) typed.off.multiplyScalar(100 / moveStep).round().multiplyScalar(moveStep / 100);
    this.showTyped();
  }
  private showTyped(): void {
    const { typed, studio } = this;
    if (!typed) return;
    const turns = this.turnsNow;
    const axis = typed.axis ?? 0;
    const own = new Vector3().setComponent(axis, 1);
    if (turns && settings().space === "own" && typed.axis !== null) own.applyQuaternion(this.start.getWorldRot(studio.selected));
    const number = Number(typed.text) || 0;
    const free = typed.axis === null && typed.from && !typed.text;
    if (turns) this.turnPicked(new Quaternion().setFromAxisAngle(free ? this.camera.getWorldDirection(new Vector3()).negate() : own, (typed.text ? number : typed.by) / DEG));
    else this.movePicked(free ? typed.off : own.multiplyScalar(typed.text ? number / 100 : typed.off.getComponent(axis)));
    const amount = turns ? `${typed.text || typed.by.toFixed(1)}°` : `${typed.text || (typed.axis === null ? typed.off.length() * 100 : typed.off.getComponent(axis) * 100).toFixed(1)} cm`;
    this.told.textContent = `${turns ? "Turn" : "Move"}${typed.axis === null && !typed.text ? "" : ` ${AXES[axis]}`}: ${typed.from || typed.text ? amount : "type a number"}. X, Y, Z pick a direction, Enter keeps it, Esc does not.`;
    this.told.hidden = false;
    this.redraw();
  }
  private dropTyping(): void {
    if (!this.typed) return;
    this.typed = null;
    this.told.hidden = true;
    this.grabbing = false;
  }
  private endTyping(keep: boolean): void {
    const { typed } = this;
    if (!typed) return;
    this.dropTyping();
    if (keep && (typed.text || typed.from)) void this.studio.attempt(() => this.studio.keyPose("Pose", this.pose));
    this.place();
    this.redraw();
  }

  private handles(): number[] {
    return this.fingers ? [...this.studio.rig.bones.keys()] : posable(this.studio);
  }
  /** Where a joint is on the page, or null when it is behind the camera. */
  placeOf(bone: number): { x: number; y: number } | null {
    if (bone < 0) return null;
    const { x, y, shown } = this.onScreen(bone), box = this.main.marks.getBoundingClientRect();
    return shown ? { x: x + box.x, y: y + box.y } : null;
  }
  /** Whether the handles move, and don't turn. */
  get moves(): boolean { return this.mode === "translate"; }
  private onScreen(bone: number, pose = this.pose, { camera, box }: Pane = this.main): { x: number; y: number; shown: boolean } {
    const v = pose.getWorldPos(bone).project(camera);
    return { x: ((v.x + 1) / 2) * box.w, y: ((1 - v.y) / 2) * box.h, shown: v.z < 1 };
  }
  private nearest(e: PointerEvent, pane: Pane): number {
    const box = pane.marks.getBoundingClientRect();
    let best = -1;
    let gap = 13;
    for (const bone of this.handles()) {
      const p = this.onScreen(bone, this.pose, pane);
      const d = Math.hypot(p.x - (e.clientX - box.left), p.y - (e.clientY - box.top));
      if (p.shown && d < gap) [best, gap] = [bone, d];
    }
    return best;
  }
  /** The next drag picks every joint inside a box. */
  pickWithBox(): void {
    if (this.studio.playing || this.layout) return;
    this.boxing = "ready";
    for (const p of this.panes) { p.orbit.enabled = false; p.gizmo.enabled = false; p.marks.style.cursor = "crosshair"; }
  }
  private listenForPicks(pane: Pane): void {
    const { marks, gizmo } = pane;
    let down: PointerEvent | null = null;
    const spot = (e: PointerEvent) => { const box = marks.getBoundingClientRect(); return { x: e.clientX - box.left, y: e.clientY - box.top }; };
    marks.addEventListener("pointerdown", (e) => {
      if (this.boxing === "ready" && e.button === 0) { this.boxing = { ...spot(e), to: spot(e) }; marks.setPointerCapture(e.pointerId); return; }
      // Dragging an arrow or a ring moves it, whatever else lies there. A click without a move still picks the joint.
      down = gizmo.axis && gizmo.enabled && e.button === 0 && (pane.hover < 0 || pane.hover === this.studio.selected) ? null : e;
    });
    marks.addEventListener("pointermove", (e) => {
      if (this.boxing && this.boxing !== "ready") { this.boxing.to = spot(e); this.redraw(); return; }
      if (e.buttons || this.studio.playing || this.layout || this.boxing || this.typed) return;
      const hover = this.nearest(e, pane);
      if (hover === pane.hover) return;
      pane.hover = hover;
      marks.style.cursor = hover >= 0 ? "pointer" : "";
      this.redraw();
    });
    marks.addEventListener("pointerleave", () => { if (pane.hover >= 0) { pane.hover = -1; this.redraw(); } });
    marks.addEventListener("pointerup", (e) => {
      if (this.boxing && this.boxing !== "ready") {
        const { x, y, to } = this.boxing;
        const inside = this.handles().filter((b) => { const p = this.onScreen(b, this.pose, pane); return p.shown && p.x >= Math.min(x, to.x) && p.x <= Math.max(x, to.x) && p.y >= Math.min(y, to.y) && p.y <= Math.max(y, to.y); });
        this.boxing = null;
        for (const p of this.panes) { p.orbit.enabled = true; p.gizmo.enabled = true; p.marks.style.cursor = ""; }
        this.studio.pickAll(e.shiftKey ? [...this.studio.picked, ...inside] : inside);
        return;
      }
      if (!down || Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 4) return;
      if (e.button === 2) { this.onmenu?.(e, this.layout ? -1 : this.nearest(e, pane)); return; }
      if (e.button !== 0) return;
      if (this.layout) {
        const box = marks.getBoundingClientRect();
        const ray = new Raycaster();
        ray.setFromCamera(new Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), pane.camera);
        this.layout.pick(ray);
      } else {
        const bone = this.nearest(e, pane);
        if (e.shiftKey || e.ctrlKey || e.metaKey) { if (bone >= 0) this.studio.select(bone, "toggle"); } else this.studio.select(bone);
      }
    });
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: t } = this.host;
    if (!w || !t) return;
    this.renderer.setSize(w, t);
    const ratio = this.renderer.getPixelRatio();
    const [half, tall] = [Math.floor(w / 2) - 1, Math.floor(t / 2) - 1];
    const boxes = this.four ? [{ x: w - half, y: 0, w: half, h: tall }, { x: 0, y: 0, w: half, h: tall }, { x: 0, y: t - tall, w: half, h: tall }, { x: w - half, y: t - tall, w: half, h: tall }] : [{ x: 0, y: 0, w, h: t }];
    this.panes.forEach((p, i) => {
      p.box = boxes[i]!;
      Object.assign(p.marks, { width: p.box.w * ratio, height: p.box.h * ratio });
      Object.assign(p.marks.style, { left: `${p.box.x}px`, top: `${p.box.y}px`, width: `${p.box.w}px`, height: `${p.box.h}px` });
      this.shapeFlat(p);
    });
    this.camera.aspect = this.ratio;
    this.camera.updateProjectionMatrix();
    // At once, since a resized canvas is empty until it is drawn on.
    this.dirty = true;
  }

  private readonly tick = (now: number): void => {
    requestAnimationFrame(this.tick);
    const seconds = Math.min((now - this.before) / 1000, 0.1);
    this.before = now;
    if (this.studio.playing) this.studio.advance(seconds);
    this.onTick?.(seconds);
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
  };

  private draw(): void {
    const { studio } = this;
    if (this.live) this.pose.copy(this.live.pose);
    const { pose } = this;
    pose.applyTo(studio.character.source);
    for (const p of this.performers) sampleMotion({ ...p.motion, loop: false }, this.live?.frame ?? studio.frame, p.pose).applyTo(p.source);
    const keys = this.ghostKeys && this.ghosts.length ? [...new Set(studio.spots.map((k) => k.frame))].sort((x, y) => x - y) : null;
    for (const g of this.ghosts) {
      const now = Math.round(studio.frame);
      const near = keys && (g.side < 0 ? keys.filter((k) => k < now).at(g.side) : keys.filter((k) => k > now)[g.side - 1]);
      const at = keys ? near ?? -1 : now + g.side * this.ghostGap;
      g.group.visible = !this.live && !this.layout && at >= 0 && at <= studio.last;
      if (g.group.visible) studio.poseAt(at, g.pose).applyTo(g.source);
    }
    const { follow } = settings();
    const led = follow === "joint" && studio.selected >= 0 ? studio.selected : studio.body.need("pelvis");
    const hip = pose.getWorldPos(studio.body.need("pelvis")).setY(0);
    if (!this.grabbing) {
      const lead = follow === "joint" && studio.selected >= 0 ? pose.getWorldPos(led) : hip.clone();
      // Another joint to go along with is no reason to jump there.
      if (this.led === led && !this.layout && follow !== "nothing") for (const p of this.panes) {
        const moved = lead.clone().sub(this.lead);
        p.camera.position.add(moved);
        p.orbit.target.add(moved);
        p.camera.updateMatrixWorld();
      }
      this.led = led;
      this.lead.copy(lead);
      this.hip.copy(hip);
      this.camera.updateMatrixWorld();
    }
    this.lightAt(this.hip);
    if (this.cameraMode !== "free") this.rideAlong();
    const level = this.camera.quaternion.clone();
    if (this.roll) this.camera.rotateZ(this.roll * (Math.PI / 180));
    const undress = this.dressFor(this.drawStyle);
    const tools = this.panes.map((p) => [p.gizmo.getHelper(), p.gizmo.getHelper().visible] as const);
    const tall = this.host.clientHeight;
    this.renderer.setScissorTest(this.four);
    for (const pane of this.panes) {
      const { x, y, w, h: t } = pane.box;
      for (const [helper, on] of tools) helper.visible = on && helper === pane.gizmo.getHelper();
      this.renderer.setViewport(x, tall - y - t, w, t);
      this.renderer.setScissor(x, tall - y - t, w, t);
      this.renderer.render(this.scene, pane.camera);
    }
    for (const [helper, on] of tools) helper.visible = on;
    undress();
    this.camera.quaternion.copy(level);
    for (const pane of this.panes) this.drawMarks(pane);
  }
  private led = -1;
  private readonly lead = new Vector3();

  private readonly suits: Partial<Record<DrawStyle, Material>> = {};
  /** Puts another surface on him for one drawing, and gives back what takes it off again. */
  private dressFor(style: DrawStyle): () => void {
    if (style === "full" || this.layout) return () => {};
    const suit = this.suits[style] ??= {
      clay: () => new MeshStandardMaterial({ color: "#b9b3aa", roughness: 0.95 }), dark: () => new MeshBasicMaterial({ color: "#1e2226" }),
      wire: () => new MeshBasicMaterial({ color: "#c9d6dd", wireframe: true }), glass: () => new MeshStandardMaterial({ color: "#c9d6dd", transparent: true, opacity: 0.3, depthWrite: false }),
    }[style]();
    const was: [Mesh, Material | Material[]][] = [];
    this.studio.character.model.traverse((o) => { const m = o as Mesh; if (m.isMesh) { was.push([m, m.material]); m.material = Array.isArray(m.material) ? m.material.map(() => suit) : suit; } });
    const { background } = this.scene;
    const [grid, shade] = [this.grid.visible, this.shade.visible];
    if (style === "dark") { this.scene.background = new Color("#e9ecea"); this.grid.visible = this.shade.visible = false; }
    return () => {
      for (const [m, material] of was) m.material = material;
      this.scene.background = background;
      this.grid.visible = grid;
      this.shade.visible = shade;
    };
  }

  /** Puts the camera behind his shoulder or in his eyes. */
  private rideAlong(): void {
    const { pose, camera } = this;
    const { body, rig } = this.studio;
    const head = body.need("head");
    const eyes = pose.getWorldPos(head);
    const front = new Vector3(0, 0, 1);
    if (this.cameraMode === "eyes") {
      front.applyQuaternion(pose.getWorldRot(head).multiply(new Pose(rig).getWorldRot(head).invert()));
      eyes.addScaledVector(front, 0.13).add(new Vector3(0, 0.1, 0));
    } else {
      front.applyAxisAngle(new Vector3(0, 1, 0), standing(body, pose).yaw);
      eyes.addScaledVector(front, -1.9).add(new Vector3(-front.z * 0.45, 0.22, front.x * 0.45));
    }
    camera.position.copy(eyes);
    camera.lookAt(eyes.addScaledVector(front, 5));
    camera.updateMatrixWorld();
  }

  private pathOf(bone: number): Vector3[] {
    const { studio } = this;
    const had = this.paths.get(bone);
    if (had?.motion === studio.shown && had.layers === studio.layers) return had.points;
    if (this.paths.size > 12) this.paths.clear();
    const pose = new Pose(studio.rig);
    const points = Array.from({ length: studio.last + 1 }, (_, f) => studio.poseAt(f, pose).getWorldPos(bone));
    this.paths.set(bone, { motion: studio.shown, layers: studio.layers, points });
    return points;
  }
  private drawPaths(ink: CanvasRenderingContext2D, pane: Pane): void {
    const { studio } = this;
    const { body } = studio;
    const ends = ["hand_l", "hand_r", "foot_l", "foot_r"].map((n) => body.find(n)).filter((b) => b >= 0);
    // With nothing picked, the hands and feet tell the most.
    const bones = studio.picked.size ? [...studio.picked].slice(0, 6) : ends;
    for (const bone of bones) {
      const spots = this.pathOf(bone).map((p) => { const v = p.clone().project(pane.camera); return [((v.x + 1) / 2) * pane.box.w, ((1 - v.y) / 2) * pane.box.h] as const; });
      ink.strokeStyle = this.drawStyle === "dark" ? "#5b666d" : "#f4f6f5";
      ink.lineWidth = 1.5;
      ink.beginPath();
      for (const [x, y] of spots) ink.lineTo(x, y);
      ink.stroke();
      const keyed = new Set(studio.spots.filter((s) => s.bone === bone).map((s) => s.frame));
      const every = Math.max(1, Math.ceil(spots.length / 400));
      spots.forEach(([x, y], f) => {
        if (f % every && !keyed.has(f)) return;
        ink.fillStyle = f < studio.frame ? RED : BLUE;
        ink.beginPath();
        if (keyed.has(f)) ink.rect(x - 4, y - 4, 8, 8); else ink.arc(x, y, f % 5 ? 1.8 : 3, 0, Math.PI * 2);
        ink.fill();
      });
    }
  }
  private drawMarks(pane: Pane): void {
    const { marks, box, side } = pane;
    const ink = marks.getContext("2d")!;
    const ratio = this.renderer.getPixelRatio();
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    ink.clearRect(0, 0, box.w, box.h);
    const { studio } = this;
    if (side !== "free") { ink.font = "500 13px Barlow"; ink.fillStyle = "#b9c1c6"; ink.fillText(SIDES[side][2], 12, box.h - 12); }
    // A frame that only clears a canvas can leave an old one on the screen, so the empty layer is hidden too.
    const idle = !this.layout && (studio.playing || studio.preview || this.live || this.cameraMode === "eyes");
    const path = this.showPath && !this.live && !this.layout;
    marks.style.opacity = idle && !path && !this.bones && side === "free" ? "0" : "1";
    if (path) this.drawPaths(ink, pane);
    if (this.layout) {
      if (side !== "free") return;
      const { x, y, w, h: t } = this.frame(this.layout.ratio);
      const [all, tall] = [box.w, box.h];
      ink.fillStyle = "rgba(30, 34, 38, 0.55)";
      for (const [l, u, r, b] of [[0, 0, all, y], [0, y + t, all, tall], [0, y, x, y + t], [x + w, y, all, y + t]] as const) ink.fillRect(l, u, r - l, b - u);
      ink.strokeStyle = "#e9ecea";
      ink.lineWidth = 1.5;
      ink.strokeRect(x, y, w, t);
      return;
    }
    if (this.bones || this.drawStyle === "glass") {
      ink.strokeStyle = this.drawStyle === "dark" ? "#5b666d" : "#e9ecea";
      ink.lineWidth = 1.5;
      ink.beginPath();
      for (const b of this.handles()) {
        const { parent } = studio.rig.bones[b]!;
        if (parent < 0) continue;
        const [from, to] = [this.onScreen(parent, this.pose, pane), this.onScreen(b, this.pose, pane)];
        if (from.shown && to.shown) { ink.moveTo(from.x, from.y); ink.lineTo(to.x, to.y); }
      }
      ink.stroke();
    }
    if (idle) return;
    const masked = studio.mask?.joints;
    for (const bone of this.handles()) {
      const { x, y, shown } = this.onScreen(bone, this.pose, pane);
      if (!shown) continue;
      const picked = studio.picked.has(bone);
      const hot = bone === pane.hover;
      const size = picked || hot ? 6 : 4.5;
      ink.globalAlpha = masked && !masked.has(bone) && !picked && !hot ? 0.25 : 1;
      ink.beginPath();
      if (this.moving && this.canMove(bone)) ink.rect(x - size, y - size, size * 2, size * 2);
      else ink.arc(x, y, size, 0, Math.PI * 2);
      ink.fillStyle = bone === studio.selected ? RED : picked ? "#f0a093" : hot ? BLUE : "rgba(30, 34, 38, 0.35)";
      ink.strokeStyle = picked ? "#fff" : BLUE;
      ink.lineWidth = 1.5;
      ink.fill();
      ink.stroke();
    }
    ink.globalAlpha = 1;
    if (this.boxing && this.boxing !== "ready") {
      const { x, y, to } = this.boxing;
      ink.strokeStyle = BLUE;
      ink.fillStyle = "rgba(127, 184, 218, 0.15)";
      ink.fillRect(x, y, to.x - x, to.y - y);
      ink.strokeRect(x, y, to.x - x, to.y - y);
    }
    const named = pane.hover >= 0 ? pane.hover : side === "free" ? studio.selected : -1;
    if (named < 0) return;
    const { x, y } = this.onScreen(named, this.pose, pane);
    const more = pane.hover < 0 && studio.picked.size > 1 ? ` and ${studio.picked.size - 1} more` : "";
    ink.font = "500 13px Barlow";
    ink.fillStyle = "#fff";
    ink.strokeStyle = "rgba(30, 34, 38, 0.8)";
    ink.lineWidth = 3;
    ink.strokeText(studio.body.nameOf(named) + more, x + 12, y - 10);
    ink.fillText(studio.body.nameOf(named) + more, x + 12, y - 10);
  }
}
