import type { Object3D } from "three";
import { Humanoid } from "../core/humanoid";
import { applyLayers, type Ease, easeKeys, flatten, keyBone, type Layer, moveKeys, newLayer, removeKey } from "../core/layers";
import type { Library } from "../core/library";
import { type Motion, restMotion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import { retarget } from "../core/retarget";
import type { Rig, RigSource } from "../core/rig";
import type { AnimalShape } from "../labs/animals";
import { rigOf, type SavedMotion, type Store } from "../core/store";

export interface Character {
  readonly id: string;
  readonly name: string;
  readonly model: Object3D;
  readonly source: RigSource;
  /** Set for an animal that was built here, so it can be built again. */
  readonly shape?: AnimalShape;
  /** The meshes it is made of, which can be put away one by one. */
  readonly pieces?: readonly BodyPiece[];
}
export interface BodyPiece { readonly name: string; readonly mesh: Object3D; readonly parent: Object3D }

interface Work {
  readonly motion: Motion;
  readonly layers: readonly Layer[];
  /** The layer new keys go to. */
  readonly layer: number;
}
interface Step {
  readonly label: string;
  readonly before: Work;
  readonly after: Work;
}

type Change = "motion" | "frame" | "selection" | "character" | "saved" | "play" | "message" | "history" | "cast" | "shots" | "pages";

const sameSkeleton = (a: Rig, b: Rig) => a === b || (a.size === b.size && a.bones.every((x, i) => {
  const y = b.bones[i]!;
  return x.name === y.name && x.parent === y.parent && x.restPos.every((v, k) => Math.abs(v - y.restPos[k]!) < 1e-3);
}));

/** What is on the stage, and every way of changing it. Panels listen to it and never to each other. */
export class Studio {
  private readonly listeners = new Map<Change, Set<() => void>>();
  private readonly past: Step[] = [];
  private readonly future: Step[] = [];
  private work: Work;
  body: Humanoid;

  /** A tool's result, shown in place of the work until it is kept or dropped. */
  preview: Motion | null = null;
  frame = 0;
  playing = false;
  speed = 1;
  repeat = true;
  selected = -1;
  message: { text: string; bad: boolean } | null = null;
  saved: readonly SavedMotion[] = [];

  constructor(readonly library: Library, readonly store: Store, public character: Character, firstClip: string) {
    this.body = new Humanoid(character.source.rig);
    this.work = this.fresh(this.fit(library.read(firstClip), library.rig));
  }

  on(changes: Change | readonly Change[], fn: () => void): void {
    for (const c of [changes].flat() as Change[]) {
      if (!this.listeners.has(c)) this.listeners.set(c, new Set());
      this.listeners.get(c)!.add(fn);
    }
  }
  emit(...changes: Change[]): void {
    const called = new Set<() => void>();
    for (const c of changes) for (const fn of this.listeners.get(c) ?? []) if (!called.has(fn)) { called.add(fn); fn(); }
  }

  get rig(): Rig { return this.character.source.rig; }
  get motion(): Motion { return this.work.motion; }
  get layers(): readonly Layer[] { return this.work.layers; }
  get layer(): number { return this.work.layer; }
  /** The motion on show: a tool's preview, or the work. */
  get shown(): Motion { return this.preview ?? this.work.motion; }
  get last(): number { return this.shown.frames - 1; }
  get undoLabel(): string | null { return this.past.at(-1)?.label ?? null; }
  get redoLabel(): string | null { return this.future.at(-1)?.label ?? null; }

  private fresh(motion: Motion): Work {
    return { motion, layers: [newLayer("Edits")], layer: 0 };
  }
  private fit(motion: Motion, rig: Rig): Motion {
    if (sameSkeleton(rig, this.rig)) return motion;
    if (new Humanoid(rig).fourLegged !== this.body.fourLegged)
      throw new Error(this.body.fourLegged ? "This animation is for a person, and an animal is on the stage. Choose a person under Character first." : "This animation is for an animal. Bring one in from the Animals tab first.");
    return retarget(motion, rig, this.rig);
  }

  private change(label: string, after: Work): void {
    this.past.push({ label, before: this.work, after });
    if (this.past.length > 200) this.past.shift();
    this.future.length = 0;
    this.show(after);
  }
  private show(work: Work): void {
    this.work = work;
    this.preview = null;
    this.frame = Math.min(this.frame, this.last);
    this.emit("motion", "frame", "history");
  }
  undo(): void {
    const step = this.past.pop();
    if (!step) return;
    this.future.push(step);
    this.show(step.before);
  }
  redo(): void {
    const step = this.future.pop();
    if (!step) return;
    this.past.push(step);
    this.show(step.after);
  }

  say(text: string, bad = false): void {
    this.message = { text, bad };
    this.emit("message");
  }
  /** Runs something that may fail and tells the user why if it does. */
  async attempt(job: () => Promise<void> | void): Promise<void> {
    try {
      await job();
    } catch (error) {
      console.error(error);
      this.say(error instanceof Error ? error.message : String(error), true);
    }
  }

  /** The pose at a frame, which may fall between two, with the layers over it. */
  poseAt(frame: number, out: Pose): Pose {
    if (this.preview) return sampleMotion({ ...this.preview, loop: false }, frame, out);
    return applyLayers(this.layers, frame, sampleMotion({ ...this.motion, loop: false }, frame, out));
  }
  /** The animation as it plays now, with its layers folded in. */
  baked(name = this.motion.name): Motion {
    return this.preview ? { ...this.preview, name } : flatten(this.rig, this.motion, this.layers, name);
  }

  seek(frame: number): void {
    this.frame = Math.min(Math.max(frame, 0), this.last);
    this.emit("frame");
  }
  step(by: number): void {
    this.setPlaying(false);
    this.seek(Math.round(this.frame) + by);
  }
  setPlaying(on: boolean): void {
    if (on && !this.repeat && this.frame >= this.last) this.frame = 0;
    this.playing = on && this.last > 0;
    if (!this.playing) this.frame = Math.round(this.frame);
    this.emit("play", "frame");
  }
  advance(seconds: number): void {
    const next = this.frame + seconds * this.shown.fps * this.speed;
    if (next < this.last) this.frame = next;
    else if (this.repeat) this.frame = next % this.last;
    else {
      this.frame = this.last;
      this.playing = false;
      this.emit("play");
    }
    this.emit("frame");
  }
  select(bone: number): void {
    if (bone === this.selected) return;
    this.selected = bone;
    this.emit("selection");
  }

  setPreview(motion: Motion | null): void {
    this.preview = motion;
    this.frame = Math.min(this.frame, this.last);
    this.emit("motion", "frame");
  }
  /** Puts a finished motion on the stage, as one step of undo. */
  open(motion: Motion, label = `Open ${motion.name}`): void {
    this.change(label, this.fresh(motion));
  }
  /** A library animation, moved onto the character on the stage. */
  libraryMotion(id: string): Motion {
    return this.fit(this.library.read(id), this.library.rig);
  }
  openClip(id: string): void {
    this.frame = 0;
    this.open(this.libraryMotion(id));
  }
  savedMotion(saved: SavedMotion): Motion {
    return this.fit(saved.motion, rigOf(saved));
  }
  openSaved(saved: SavedMotion): void {
    this.frame = 0;
    this.open(this.savedMotion(saved));
  }

  /** Puts another character on the stage. It takes over the animation, or `start` when given one of its own. */
  wear(character: Character, start?: Motion): void {
    const old = this.rig;
    const played = this.baked();
    const wasAnimal = this.body.fourLegged;
    this.character = character;
    this.body = new Humanoid(character.source.rig);
    this.selected = -1;
    // Steps before this hold another skeleton's poses, so undo starts again here.
    this.past.length = 0;
    this.future.length = 0;
    const swapped = wasAnimal !== this.body.fourLegged;
    this.work = this.fresh(start ?? (!swapped ? this.fit(played, old) : this.body.fourLegged ? restMotion(this.rig, "Standing", 31) : this.libraryMotion("Idle_Loop")));
    this.preview = null;
    this.emit("character", "motion", "frame", "selection", "history");
  }

  setLayers(label: string, layers: readonly Layer[], layer = this.layer): void {
    this.change(label, { motion: this.motion, layers, layer: Math.min(layer, layers.length - 1) });
  }
  pickLayer(layer: number): void {
    this.work = { ...this.work, layer };
    this.emit("motion");
  }
  /** Keys every joint that `pose` moves away from what plays now. */
  keyPose(label: string, pose: Pose, only?: ReadonlySet<number>): void {
    if (this.preview) throw new Error("Keep or discard the preview before posing.");
    const frame = Math.round(this.frame);
    const now = this.poseAt(frame, new Pose(this.rig));
    let layers = [...this.layers];
    let count = 0;
    for (let b = 0; b < this.rig.size; b++) {
      if (only && !only.has(b)) continue;
      const turn = pose.rot.subarray(b * 4, b * 4 + 4);
      const place = pose.pos.subarray(b * 3, b * 3 + 3);
      const dot = turn.reduce((sum, v, k) => sum + v * now.rot[b * 4 + k]!, 0);
      if (only || Math.abs(dot) < 1 - 1e-7) {
        layers = keyBone(layers, this.layer, this.motion, this.rig, "rot", b, frame, [...turn]);
        count++;
      }
      if (place.some((v, k) => Math.abs(v - now.pos[b * 3 + k]!) > 1e-5)) {
        layers = keyBone(layers, this.layer, this.motion, this.rig, "pos", b, frame, [...place]);
        count++;
      }
    }
    if (count) this.setLayers(label, layers);
  }
  deleteKeys(bone: number): void {
    const layer = this.layers[this.layer]!;
    const frame = Math.round(this.frame);
    const next = removeKey(removeKey(layer, "rot", bone, frame), "pos", bone, frame);
    this.setLayers("Delete keys", this.layers.map((l) => (l === layer ? next : l)));
  }

  moveKeys(bone: number, from: number, to: number): void {
    this.setLayers("Move key", this.layers.map((l, i) => (i === this.layer ? moveKeys(l, bone, from, to) : l)));
  }
  easeKeys(bone: number, frame: number, ease: Ease): void {
    this.setLayers("Change how a key goes on", this.layers.map((l, i) => (i === this.layer ? easeKeys(l, bone, frame, ease) : l)));
  }

  async loadSaved(): Promise<void> {
    this.saved = await this.store.all("motions");
    this.emit("saved");
  }
  async save(name: string): Promise<void> {
    const motion = this.baked(name);
    await this.store.put("motions", { id: crypto.randomUUID(), savedAt: Date.now(), motion, bones: this.rig.bones, ...(this.rig.parts && { parts: this.rig.parts }) });
    await this.loadSaved();
    this.say(`Saved "${name}" to My animations.`);
  }
  async forget(saved: SavedMotion): Promise<void> {
    await this.store.remove("motions", saved.id);
    await this.loadSaved();
  }
}
