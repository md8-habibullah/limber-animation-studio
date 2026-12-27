import {
  ArrowHelper, Box3, Color, DirectionalLight, GridHelper, Group, HemisphereLight, Mesh, MeshBasicMaterial, Object3D,
  PerspectiveCamera, PlaneGeometry, Raycaster, Scene, ShadowMaterial, type SkinnedMesh, type Texture, Vector2, Vector3, WebGLRenderer,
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
import { check, h, slider } from "./dom";
import type { Studio } from "./studio";

const BLUE = "#7fb8da";
const RED = "#e0523f";
const SMALL = /^(thumb|index|middle|ring|pinky|mixamorig(Left|Right)Hand.)|leaf|_end$|^ik_|^socket/i;

export class Viewport {
  private readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(35, 1, 0.05, 200);
  private readonly orbit: OrbitControls;
  private readonly gizmo: TransformControls;
  private readonly proxy = new Object3D();
  private readonly marks: HTMLCanvasElement;
  private readonly sun = new DirectionalLight("#fff4e2", 2.6);
  private readonly hip = new Vector3();
  /** How big the one on the stage is, as a part of a person. */
  private size = 1;
  private pose!: Pose;
  private start!: Pose;
  private grabbing = false;
  private dirty = true;
  private before = performance.now();
  private arrow: ArrowHelper | null = null;
  private hover = -1;
  private mode: "rotate" | "translate" = "rotate";
  fingers = false;

  /** A pose from outside the timeline, shown while someone steers him. `frame` times the others. */
  live: { pose: Pose; frame: number } | null = null;
  /** Called on every screen refresh with the seconds since the last. */
  onTick: ((seconds: number) => void) | null = null;
  cameraMode: "free" | "shoulder" | "eyes" = "free";
  /** Draws where the picked joint goes, and how he stood a little before and after. */
  showPath = false;
  ghostGap = 0;
  private path: { bone: number; motion: Motion; layers: unknown; points: Vector3[] } | null = null;
  private ghosts: { group: Group; source: RigSource; pose: Pose; side: 1 | -1 }[] = [];

  /** Set while a scene is being laid out: the joints hide and the floor view stops following him. */
  layout: { ratio: number; pick: (ray: Raycaster) => void } | null = null;
  /** Something other than a joint for the gizmo to move over the floor or turn. */
  private mover: { object: Object3D; turn: boolean; during?: () => void; done: () => void } | null = null;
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
      throw new Error("This browser has 3D graphics turned off. Turn on hardware acceleration in its settings, then reload this page.", { cause });
    }
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor("#4b5259"); // Seen while pictures without a background are drawn.
    this.renderer.shadowMap.enabled = true;
    this.marks = h("canvas", { class: "marks" });
    host.append(this.renderer.domElement, this.marks);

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
    this.orbit = new OrbitControls(this.camera, this.marks);
    this.orbit.target.set(0, 0.95, 0);
    this.orbit.addEventListener("change", () => this.redraw());
    this.orbit.update();

    this.gizmo = new TransformControls(this.camera, this.marks);
    this.gizmo.setSize(0.75);
    this.gizmo.setSpace("local");
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener("change", () => this.redraw());
    this.gizmo.addEventListener("dragging-changed", (e) => (e.value ? this.grab() : this.release()));
    this.gizmo.addEventListener("objectChange", () => this.drag());

    this.listenForPicks();
    this.dress();
    studio.on("character", () => this.dress());
    studio.on(["motion", "frame", "selection"], () => { this.place(); this.redraw(); });
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    requestAnimationFrame(this.tick);
  }

  redraw(): void { this.dirty = true; }

  setMode(mode: "rotate" | "translate"): void {
    this.mode = mode;
    this.place();
    this.redraw();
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
  get ratio(): number { return this.host.clientWidth / this.host.clientHeight; }
  drawNow(): void { this.dirty = false; this.draw(); }
  setGhosts(gap: number): void {
    this.ghostGap = gap;
    for (const g of this.ghosts) g.group.removeFromParent();
    this.ghosts = !gap ? [] : ([-1, 1] as const).map((side) => {
      const group = cloneModel(this.studio.character.model) as Group;
      const mist = new MeshBasicMaterial({ color: side < 0 ? RED : BLUE, transparent: true, opacity: 0.22, depthWrite: false });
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
    const { clientWidth: w, clientHeight: t } = this.host;
    const wide = Math.min(w - 32, (t - 32) * ratio);
    return { x: (w - wide) / 2, y: (t - wide / ratio) / 2, w: wide, h: wide / ratio };
  }
  /** Height of the picture in degrees, for a frame of this shape. */
  frameLens(ratio: number, lens = this.camera.fov): number {
    return (Math.atan(Math.tan((lens * Math.PI) / 360) * (this.frame(ratio).h / this.host.clientHeight)) * 360) / Math.PI;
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
    if (side === "start") { this.stepBack(); this.redraw(); return; }
    const { body } = this.studio;
    const { yaw } = standing(body, this.pose);
    const way = { front: new Vector3(0, 0.06, 1), side: new Vector3(1, 0.06, 0), top: new Vector3(0, 1, 0.001) }[side].normalize().applyAxisAngle(new Vector3(0, 1, 0), yaw);
    const middle = this.hip.clone().setY(0.92 * this.size);
    const now = this.camera.position.clone().sub(this.orbit.target).normalize();
    if (side !== "top" && now.dot(way) > 0.995) { way.x *= -1; way.z *= -1; }
    this.lookFrom(middle.clone().addScaledVector(way, 4.2 * this.size), middle);
  }
  /** The way the camera looks, flat on the floor. */
  lookingAlong(): Vector3 {
    return this.camera.getWorldDirection(new Vector3()).setY(0).normalize();
  }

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
    const hidden = [...this.ground, this.gizmo.getHelper(), ...(this.arrow ? [this.arrow] : []), ...this.performers.map((p) => p.model), ...this.ghosts.map((g) => g.group), this.extras].filter((o) => o.visible);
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
    const hidden = [this.gizmo.getHelper(), ...(this.arrow ? [this.arrow] : []), ...this.ghosts.map((g) => g.group), ...(scene ? [] : [...this.performers.map((p) => p.model), this.extras, this.land])].filter((o) => o.visible);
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
    const hidden = [this.grid, this.gizmo.getHelper(), ...this.ghosts.map((g) => g.group), ...(bare ? [this.shade] : [])].filter((o) => o.visible);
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

  /** Puts the gizmo on the picked joint. */
  private place(): void {
    if (this.grabbing) return;
    const { studio, mover } = this;
    studio.poseAt(studio.frame, this.pose);
    Object.assign(this.gizmo, { showX: !mover?.turn, showY: !mover || mover.turn, showZ: !mover?.turn });
    if (mover) {
      this.gizmo.setMode(mover.turn ? "rotate" : "translate");
      this.gizmo.setSpace("world");
      this.gizmo.attach(mover.object);
      return;
    }
    if (this.layout) { this.gizmo.detach(); return; }
    const show = studio.selected >= 0 && !studio.playing && !studio.preview && !this.live;
    if (!show) { this.gizmo.detach(); return; }
    const mode = this.mode === "translate" && this.canMove(studio.selected) ? "translate" : "rotate";
    this.pose.getWorldPos(studio.selected, this.proxy.position);
    this.pose.getWorldRot(studio.selected, this.proxy.quaternion);
    this.gizmo.setMode(mode);
    this.gizmo.setSpace(mode === "rotate" ? "local" : "world");
    this.gizmo.attach(this.proxy);
  }
  private grab(): void {
    this.orbit.enabled = false;
    this.grabbing = true;
    this.start.copy(this.pose);
  }
  private drag(): void {
    if (!this.grabbing) return;
    if (this.mover) { this.mover.during?.(); this.redraw(); return; }
    const { studio, pose, proxy } = this;
    const bone = studio.selected;
    pose.copy(this.start);
    if (this.gizmo.mode === "rotate") pose.setWorldRot(bone, proxy.quaternion);
    else {
      const limb = this.limb(bone);
      if (limb) solveLimb(pose, limb, proxy.position);
      else {
        const feet = (["l", "r"] as const).map((s) => studio.body.leg(s));
        const spots = feet.map((l) => pose.getWorldPos(l.end));
        pose.setWorldPos(bone, proxy.position);
        // Moving the hips leaves the feet where they stand; moving the root takes them along.
        if (bone === studio.body.find("pelvis")) feet.forEach((l, i) => solveLimb(pose, l, spots[i]!));
      }
    }
    this.redraw();
  }
  private release(): void {
    this.orbit.enabled = true;
    if (!this.grabbing) return;
    this.grabbing = false;
    if (this.mover) { this.mover.done(); return; }
    void this.studio.attempt(() => this.studio.keyPose("Pose", this.pose));
    this.place();
  }

  private handles(): number[] {
    return this.studio.rig.bones.flatMap((b, i) => (!this.fingers && SMALL.test(b.name) ? [] : [i]));
  }
  private onScreen(bone: number): { x: number; y: number; shown: boolean } {
    const v = this.pose.getWorldPos(bone).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight, shown: v.z < 1 };
  }
  private nearest(e: PointerEvent): number {
    const box = this.marks.getBoundingClientRect();
    let best = -1;
    let gap = 13;
    for (const bone of this.handles()) {
      const p = this.onScreen(bone);
      const d = Math.hypot(p.x - (e.clientX - box.left), p.y - (e.clientY - box.top));
      if (p.shown && d < gap) [best, gap] = [bone, d];
    }
    return best;
  }
  private listenForPicks(): void {
    let down: PointerEvent | null = null;
    this.marks.addEventListener("pointerdown", (e) => { down = this.gizmo.axis && this.gizmo.enabled ? null : e; });
    this.marks.addEventListener("pointermove", (e) => {
      if (e.buttons || this.studio.playing || this.layout) return;
      const hover = this.nearest(e);
      if (hover === this.hover) return;
      this.hover = hover;
      // A joint under the gizmo's rings can still be picked.
      this.gizmo.enabled = hover < 0 || hover === this.studio.selected;
      this.marks.style.cursor = hover >= 0 ? "pointer" : "";
      this.redraw();
    });
    this.marks.addEventListener("pointerup", (e) => {
      if (!down || e.button !== 0 || Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 4) return;
      if (this.layout) {
        const box = this.marks.getBoundingClientRect();
        const ray = new Raycaster();
        ray.setFromCamera(new Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), this.camera);
        this.layout.pick(ray);
      } else this.studio.select(this.nearest(e));
    });
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: t } = this.host;
    if (!w || !t) return;
    this.renderer.setSize(w, t);
    const ratio = this.renderer.getPixelRatio();
    Object.assign(this.marks, { width: w * ratio, height: t * ratio });
    this.camera.aspect = w / t;
    this.camera.updateProjectionMatrix();
    this.redraw();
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
    for (const g of this.ghosts) {
      const at = Math.round(studio.frame) + g.side * this.ghostGap;
      g.group.visible = !this.live && !this.layout && at >= 0 && at <= studio.last;
      if (g.group.visible) studio.poseAt(at, g.pose).applyTo(g.source);
    }
    const hip = pose.getWorldPos(studio.body.need("pelvis")).setY(0);
    if (!this.grabbing) {
      const moved = hip.clone().sub(this.hip);
      if (!this.layout) {
        this.camera.position.add(moved);
        this.orbit.target.add(moved);
      }
      this.hip.copy(hip);
      this.camera.updateMatrixWorld();
    }
    this.lightAt(this.hip);
    if (this.cameraMode !== "free") this.rideAlong();
    const level = this.camera.quaternion.clone();
    if (this.roll) this.camera.rotateZ(this.roll * (Math.PI / 180));
    this.renderer.render(this.scene, this.camera);
    this.camera.quaternion.copy(level);
    this.drawMarks();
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

  private drawPath(ink: CanvasRenderingContext2D): void {
    const { studio } = this;
    if (this.path?.bone !== studio.selected || this.path.motion !== studio.shown || this.path.layers !== studio.layers) {
      const pose = new Pose(studio.rig);
      this.path = { bone: studio.selected, motion: studio.shown, layers: studio.layers, points: Array.from({ length: studio.last + 1 }, (_, f) => studio.poseAt(f, pose).getWorldPos(studio.selected)) };
    }
    const spots = this.path.points.map((p) => { const v = p.clone().project(this.camera); return [((v.x + 1) / 2) * this.host.clientWidth, ((1 - v.y) / 2) * this.host.clientHeight] as const; });
    ink.strokeStyle = "#f4f6f5";
    ink.lineWidth = 1.5;
    ink.beginPath();
    for (const [x, y] of spots) ink.lineTo(x, y);
    ink.stroke();
    spots.forEach(([x, y], f) => {
      ink.fillStyle = f < studio.frame ? RED : BLUE;
      ink.beginPath();
      ink.arc(x, y, f % 5 ? 1.8 : 3, 0, Math.PI * 2);
      ink.fill();
    });
  }
  private drawMarks(): void {
    const ink = this.marks.getContext("2d")!;
    const ratio = this.renderer.getPixelRatio();
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    ink.clearRect(0, 0, this.host.clientWidth, this.host.clientHeight);
    const { studio } = this;
    // A frame that only clears a canvas can leave an old one on the screen, so the empty layer is hidden too.
    const idle = !this.layout && (studio.playing || studio.preview || this.live || this.cameraMode === "eyes");
    const path = this.showPath && studio.selected >= 0 && !this.live && !this.layout;
    this.marks.style.opacity = idle && !path ? "0" : "1";
    if (path) this.drawPath(ink);
    if (idle) return;
    if (this.layout) {
      const { x, y, w, h: t } = this.frame(this.layout.ratio);
      const [all, tall] = [this.host.clientWidth, this.host.clientHeight];
      ink.fillStyle = "rgba(30, 34, 38, 0.55)";
      for (const [l, u, r, b] of [[0, 0, all, y], [0, y + t, all, tall], [0, y, x, y + t], [x + w, y, all, y + t]] as const) ink.fillRect(l, u, r - l, b - u);
      ink.strokeStyle = "#e9ecea";
      ink.lineWidth = 1.5;
      ink.strokeRect(x, y, w, t);
      return;
    }
    for (const bone of this.handles()) {
      const { x, y, shown } = this.onScreen(bone);
      if (!shown) continue;
      const picked = bone === studio.selected;
      const size = picked || bone === this.hover ? 6 : 4.5;
      ink.beginPath();
      if (this.moving && this.canMove(bone)) ink.rect(x - size, y - size, size * 2, size * 2);
      else ink.arc(x, y, size, 0, Math.PI * 2);
      ink.fillStyle = picked ? RED : bone === this.hover ? BLUE : "rgba(30, 34, 38, 0.35)";
      ink.strokeStyle = picked ? "#fff" : BLUE;
      ink.lineWidth = 1.5;
      ink.fill();
      ink.stroke();
    }
    const named = this.hover >= 0 ? this.hover : studio.selected;
    if (named < 0) return;
    const { x, y } = this.onScreen(named);
    ink.font = "500 13px Barlow";
    ink.fillStyle = "#fff";
    ink.strokeStyle = "rgba(30, 34, 38, 0.8)";
    ink.lineWidth = 3;
    ink.strokeText(studio.rig.bones[named]!.name, x + 12, y - 10);
    ink.fillText(studio.rig.bones[named]!.name, x + 12, y - 10);
  }
}

/** What the view draws besides him. */
export function viewButton(view: Viewport): HTMLElement {
  const box = h("div", { class: "popover view-box", id: "view-box" },
    check("Path of the picked joint", false, (on) => { view.showPath = on; view.redraw(); }),
    check("Ghosts before and after", false, (on) => { gap.hidden = !on; view.setGhosts(on ? gap.value : 0); }),
    check("Floor grid", true, (on) => { view.grid.visible = on; view.redraw(); }));
  const gap = slider({ label: "Ghosts away by", min: 1, max: 20, step: 1, value: 5, show: (v) => `${v} frames`, onmove: (v) => view.setGhosts(v) });
  gap.hidden = true;
  box.append(gap);
  box.popover = "auto";
  const button = h("button", {}, "View");
  button.popoverTargetElement = box;
  return h("div", { class: "view-tools" }, button, box);
}
