import type { Object3D } from "three";
import { Humanoid, type Side } from "../core/humanoid";
import { applyLayers, type Ease, easeKeys, flatten, keyBone, type Layer, moveKeys, newLayer, removeKey } from "../core/layers";
import type { Library } from "../core/library";
import { type Motion, restMotion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import { retarget } from "../core/retarget";
import type { Rig, RigSource } from "../core/rig";
import type { AnimalShape } from "../labs/animals";
import type { Offset } from "../labs/weapons";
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

/** Something in a hand: one of Limber's props, or one that was imported. */
export interface Held {
  readonly kind: string;
  readonly offset: Offset;
  /** How far the fingers close round it. */
  readonly closed: number;
}
export interface Grip {
  readonly l: Held | null;
  readonly r: Held | null;
  /** The hand whose thing the free hand holds too. */
  readonly both: Side | null;
  /** The animation from before the fingers closed, and the one that came of it, so they can open again. */
  readonly before: { readonly motion: Motion; readonly closed: Motion } | null;
}
export const EMPTY_HANDS: Grip = { l: null, r: null, both: null, before: null };

export interface Work {
  readonly character: Character;
  readonly held: Grip;
  readonly motion: Motion;
  readonly layers: readonly Layer[];
  /** The layer new keys go to. */
  readonly layer: number;
}
export interface Step {
  readonly label: string;
  /** The AI app that did it, or null for the person. */
  readonly by: string | null;
  /** Steps in a row with the same word here become one, such as those of a slider. */
  readonly run: string | null;
  readonly before: Work;
  readonly after: Work;
}
/** Models are large, so undo reaches back over this many different ones and no further. */
const MOST_MODELS = 6;

type Change = "motion" | "held" | "frame" | "selection" | "character" | "saved" | "play" | "message" | "history" | "cast" | "shots" | "pages";

const sameSkeleton = (a: Rig, b: Rig) => a === b || (a.size === b.size && a.bones.every((x, i) => {
  const y = b.bones[i]!;
  return x.name === y.name && x.parent === y.parent && x.restPos.every((v, k) => Math.abs(v - y.restPos[k]!) < 1e-3);
}));

/** Moves an animation from the skeleton it was made on to another. */
export function fitMotion(motion: Motion, from: Rig, to: Rig): Motion {
  if (sameSkeleton(from, to)) return motion;
  const four = new Humanoid(to).fourLegged;
  if (new Humanoid(from).fourLegged !== four)
    throw new Error(four ? "This animation is for a person, and an animal is on the stage. Choose a person under Character first." : "This animation is for an animal. Bring one in from the Animals tab first.");
  return retarget(motion, from, to);
}

/** What is on the stage, and every way of changing it. Panels listen to it and never to each other. */
export class Studio {
  private readonly listeners = new Map<Change, Set<() => void>>();
  private readonly past: Step[] = [];
  private readonly future: Step[] = [];
  private work: Work;
  /** Set while several changes are gathered into one step. */
  private grouping = false;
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

  constructor(readonly library: Library, readonly store: Store, character: Character, firstClip: string) {
    this.body = new Humanoid(character.source.rig);
    this.work = { character, held: EMPTY_HANDS, motion: restMotion(character.source.rig, "", 1), layers: [], layer: 0 };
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

  /** Everything on the stage. It is a new object after every change, so it can be compared. */
  get now(): Work { return this.work; }
  get character(): Character { return this.work.character; }
  get held(): Grip { return this.work.held; }
  get rig(): Rig { return this.character.source.rig; }
  get motion(): Motion { return this.work.motion; }
  get layers(): readonly Layer[] { return this.work.layers; }
  get layer(): number { return this.work.layer; }
  /** The motion on show: a tool's preview, or the work. */
  get shown(): Motion { return this.preview ?? this.work.motion; }
  get last(): number { return this.shown.frames - 1; }
  get undoStep(): Step | null { return this.past.at(-1) ?? null; }
  get redoStep(): Step | null { return this.future.at(-1) ?? null; }
  /** What can be undone, the newest first. */
  get steps(): readonly Step[] { return [...this.past].reverse(); }

  private fresh(motion: Motion, to: Partial<Work> = {}): Work {
    return { ...this.work, motion, layers: [newLayer("Edits")], layer: 0, ...to };
  }
  private fit(motion: Motion, rig: Rig): Motion {
    return fitMotion(motion, rig, this.rig);
  }

  private change(label: string, after: Work, run: string | null = null): void {
    if (!this.grouping) this.remember(label, null, run, this.work, after);
    this.show(after);
  }
  private remember(label: string, by: string | null, run: string | null, before: Work, after: Work): void {
    const last = this.past.at(-1);
    if (run && last?.run === run && last.after === before) this.past[this.past.length - 1] = { ...last, after };
    else this.past.push({ label, by, run, before, after });
    if (this.past.length > 200) this.past.shift();
    this.future.length = 0;
    const models = new Set<Character>();
    for (let i = this.past.length - 1; i >= 0; i--) {
      models.add(this.past[i]!.after.character).add(this.past[i]!.before.character);
      if (models.size > MOST_MODELS) { this.past.splice(0, i + 1); break; }
    }
  }
  private show(work: Work): void {
    const other = work.character !== this.character;
    const held = work.held !== this.held;
    this.work = work;
    this.preview = null;
    if (other) { this.body = new Humanoid(this.rig); this.selected = -1; }
    this.frame = Math.min(this.frame, this.last);
    this.emit(...(other ? (["character", "selection"] as const) : []), ...(held || other ? (["held"] as const) : []), "motion", "frame", "history");
  }
  /** Makes one step of undo of everything `job` changes, and leaves no trace if it fails. */
  together<T>(label: string, by: string | null, job: () => T): T {
    if (this.grouping) return job();
    const before = this.work;
    this.grouping = true;
    try {
      const made = job();
      if (this.work !== before) { this.remember(label, by, null, before, this.work); this.emit("history"); }
      return made;
    } catch (error) {
      if (this.work !== before) this.show(before);
      throw error;
    } finally {
      this.grouping = false;
    }
  }
  /** Begins anew from what is on the stage now, with nothing to undo. */
  startAnew(): void {
    this.past.length = this.future.length = 0;
    this.emit("history");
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
  open(motion: Motion, label = `Open ${motion.name}`, held = this.held): void {
    this.change(label, this.fresh(motion, { held }));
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
  wear(character: Character, start?: Motion, label = `Use ${character.name}`, run: string | null = null): void {
    const four = new Humanoid(character.source.rig).fourLegged;
    const old = this.rig;
    const swapped = this.body.fourLegged !== four;
    const played = this.baked();
    const { rig } = character.source;
    const motion = start ?? (!swapped ? (sameSkeleton(old, rig) ? played : retarget(played, old, rig))
      : four ? restMotion(rig, "Standing", 31) : retarget(this.library.read("Idle_Loop"), this.library.rig, rig));
    this.change(label, this.fresh(motion, { character, held: four ? EMPTY_HANDS : { ...this.held, before: null } }), run);
  }
  /** Changes what the hands hold. A preview of the grip stays. */
  setHeld(label: string, held: Grip, run: string | null = null): void {
    const after = { ...this.work, held };
    if (!this.grouping) this.remember(label, null, run, this.work, after);
    this.work = after;
    this.emit("held", "history");
  }
  /** Lets go of every step a deleted character is part of. */
  forgetCharacter(id: string): void {
    const has = (s: Step) => s.before.character.id === id || s.after.character.id === id;
    this.past.splice(0, this.past.findLastIndex(has) + 1);
    if (this.future.some(has)) this.future.length = 0;
    this.emit("history");
  }

  setLayers(label: string, layers: readonly Layer[], layer = this.layer): void {
    this.change(label, { ...this.work, layers, layer: Math.min(layer, layers.length - 1) });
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
  /** Keeps animations made on this skeleton under My animations. The last one is listed first. */
  async keep(motions: readonly Motion[]): Promise<void> {
    for (const [n, motion] of motions.entries())
      await this.store.put("motions", { id: crypto.randomUUID(), savedAt: Date.now() + n, motion, bones: this.rig.bones, ...(this.rig.parts && { parts: this.rig.parts }) });
    await this.loadSaved();
  }
  async save(name: string): Promise<void> {
    await this.keep([this.baked(name)]);
    // What is on the stage is that animation now, so a file made of it carries this name.
    if (!this.preview && name !== this.motion.name) { this.work = { ...this.work, motion: { ...this.motion, name } }; this.emit("motion"); }
    this.say(`Saved "${name}" to My animations.`);
  }
  async forget(saved: SavedMotion): Promise<void> {
    await this.store.remove("motions", saved.id);
    await this.loadSaved();
  }
}
