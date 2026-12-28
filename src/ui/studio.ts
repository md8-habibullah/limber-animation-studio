import type { Object3D } from "three";
import { Humanoid, type Side } from "../core/humanoid";
import { type Between, dropSpots, faceRow, moveSpots, type Spot, spotsOf } from "../core/between";
import { FACE } from "../core/face";
import { applyLayers, flatten, keyBone, type Layer, newLayer, wholeLayers } from "../core/layers";
import type { Library } from "../core/library";
import { type Motion, restMotion, sampleMotion } from "../core/motion";
import { onlyPart } from "../core/part";
import { Pose } from "../core/pose";
import { retarget } from "../core/retarget";
import type { Rig, RigSource } from "../core/rig";
import type { AnimalShape } from "../labs/animals";
import type { Offset } from "../labs/weapons";
import { arrange, type Strip, stripOf } from "../core/strips";
import { type Paint, PLAIN, showPaint } from "../labs/surface";
import { rigOf, type SavedMotion, type Store } from "../core/store";

export interface Character {
  readonly id: string;
  readonly name: string;
  readonly model: Object3D;
  readonly source: RigSource;
  /** Its skeleton was made by Limber, so its bones may take the names another program likes. */
  readonly own?: boolean;
  /** The colors and pictures it was given, when it was. */
  readonly paint?: Paint;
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
  /** What was changed about its colors and pictures. */
  readonly paint: Paint;
  /** The animations laid out in time. `motion` is what they make together. */
  readonly strips: readonly Strip[];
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

type Change = "motion" | "held" | "frame" | "selection" | "character" | "saved" | "play" | "message" | "history" | "cast" | "shots" | "pages" | "paint" | "mask" | "range" | "media" | "marks" | "poses" | "settings";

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

/** How many numbers a key holds. */
const SIZES = { rot: 4, pos: 3, face: 1 } as const;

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
  /** The joint that was picked last, or -1. The handles of the view are on it. */
  selected = -1;
  /** Every picked joint, `selected` among them. */
  picked: ReadonlySet<number> = new Set();
  /** The only joints that tools, poses and library animations change, or null for all of them. */
  mask: { readonly name: string; readonly joints: ReadonlySet<number> } | null = null;
  /** The frames that play and that some tools work on, or null for all. */
  range: readonly [number, number] | null = null;
  message: { text: string; bad: boolean } | null = null;
  saved: readonly SavedMotion[] = [];

  constructor(readonly library: Library, readonly store: Store, character: Character, firstClip: string) {
    this.body = new Humanoid(character.source.rig);
    this.work = { character, held: EMPTY_HANDS, paint: PLAIN, strips: [], motion: restMotion(character.source.rig, "", 1), layers: [], layer: 0 };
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
    return { ...this.work, motion, strips: [stripOf(motion)], layers: [newLayer("Edits")], layer: 0, ...to };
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
    const paint = work.paint !== this.work.paint;
    const length = work.motion.frames !== this.motion.frames;
    this.work = work;
    this.preview = null;
    if (other) { this.body = new Humanoid(this.rig); this.selected = -1; this.picked = new Set(); this.mask = null; }
    if (length) this.range = null;
    if (paint || other) showPaint(work.character.model, work.paint);
    this.frame = Math.min(this.frame, this.last);
    this.emit(...(other ? (["character", "selection", "mask"] as const) : []), ...(held || other ? (["held"] as const) : []), ...(paint || other ? (["paint"] as const) : []), ...(length ? (["range"] as const) : []), "motion", "frame", "history");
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
    return { ...(this.preview ?? this.whole), name };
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
    if (on && (!this.repeat || this.range) && (this.frame >= this.playing_[1] || this.frame < this.playing_[0])) this.frame = this.playing_[0];
    this.playing = on && this.last > 0;
    if (!this.playing) this.frame = Math.round(this.frame);
    this.emit("play", "frame");
  }
  advance(seconds: number): void {
    if (this.last < 1) { this.setPlaying(false); return; }
    const next = this.frame + seconds * this.shown.fps * this.speed;
    const [first, last] = this.playing_;
    if (next < last) this.frame = Math.max(next, first);
    else if (this.repeat) this.frame = first + ((next - first) % (last - first));
    else {
      this.frame = last;
      this.playing = false;
      this.emit("play");
    }
    this.emit("frame");
  }
  /** Picks a joint alone, or adds it to the picked ones, or takes it out again. */
  select(bone: number, how: "only" | "add" | "toggle" = "only"): void {
    if (how === "only") {
      if (bone === this.selected && this.picked.size === (bone < 0 ? 0 : 1)) return;
      this.selected = bone;
      this.picked = new Set(bone < 0 ? [] : [bone]);
    } else if (bone >= 0) {
      const next = new Set(this.picked);
      if (how === "toggle" && next.has(bone)) next.delete(bone); else next.add(bone);
      this.picked = next;
      this.selected = next.has(bone) ? bone : [...next].at(-1) ?? -1;
    }
    this.emit("selection");
  }
  /** Picks all of these. The first is the one the handles are on. */
  pickAll(bones: Iterable<number>): void {
    this.picked = new Set([...bones].filter((b) => b >= 0));
    this.selected = [...this.picked][0] ?? -1;
    this.emit("selection");
  }
  setMask(name: string, joints: ReadonlySet<number> | null): void {
    this.mask = joints?.size ? { name, joints } : null;
    this.emit("mask");
  }
  setRange(range: readonly [number, number] | null): void {
    const [a, b] = range ? [Math.max(0, Math.min(...range)), Math.min(this.last, Math.max(...range))] : [0, this.last];
    this.range = b > a && (a > 0 || b < this.last) ? [a, b] : null;
    this.emit("range");
  }
  private get playing_(): readonly [number, number] { return this.range && !this.preview ? this.range : [0, this.last]; }

  /** The work with its layers folded in, worked out once for each state. */
  private folded: { work: Work; motion: Motion } | null = null;
  private get whole(): Motion {
    if (this.folded?.work.motion !== this.work.motion || this.folded.work.layers !== this.work.layers) this.folded = { work: this.work, motion: flatten(this.rig, this.motion, this.layers) };
    return this.folded.motion;
  }
  /** What a tool made, on the masked joints alone. One that changed the length changes the whole body. */
  private masked(motion: Motion): Motion {
    return this.mask && motion.frames === this.motion.frames ? { ...onlyPart(this.rig, this.whole, { ...motion, loop: false }, this.mask.joints), name: motion.name, loop: motion.loop } : motion;
  }

  setPreview(motion: Motion | null): void {
    this.preview = motion && this.masked(motion);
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
  openClip(id: string): void { this.bringUp(this.libraryMotion(id)); }
  /** Puts an animation on the stage. With a mask, its joints alone do it while the rest goes on. */
  bringUp(motion: Motion): void {
    if (this.mask && !this.preview) {
      const joints = this.mask.joints;
      this.open({ ...onlyPart(this.rig, this.whole, motion, joints), name: `${this.motion.name}, ${motion.name.toLowerCase()}` }, `${motion.name} on ${this.mask.name.toLowerCase()}`);
      return;
    }
    this.frame = 0;
    this.open(motion);
  }
  savedMotion(saved: SavedMotion): Motion {
    return this.fit(saved.motion, rigOf(saved));
  }
  openSaved(saved: SavedMotion): void {
    this.bringUp(this.savedMotion(saved));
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
    this.change(label, this.fresh(motion, { character, paint: character.paint ?? PLAIN, held: four ? EMPTY_HANDS : { ...this.held, before: null } }), run);
  }
  /** Changes what the hands hold. A preview of the grip stays. */
  setHeld(label: string, held: Grip, run: string | null = null): void {
    const after = { ...this.work, held };
    if (!this.grouping) this.remember(label, null, run, this.work, after);
    this.work = after;
    this.emit("held", "history");
  }
  setPaint(label: string, paint: Paint, run: string | null = null): void {
    const after = { ...this.work, paint };
    if (!this.grouping) this.remember(label, null, run, this.work, after);
    this.work = after;
    showPaint(this.character.model, paint);
    this.emit("paint", "history", "frame");
  }
  /** Lets go of every step a deleted character is part of. */
  forgetCharacter(id: string): void {
    const has = (s: Step) => s.before.character.id === id || s.after.character.id === id;
    this.past.splice(0, this.past.findLastIndex(has) + 1);
    if (this.future.some(has)) this.future.length = 0;
    this.emit("history");
  }

  setLayers(label: string, layers: readonly Layer[], layer = this.layer): void {
    this.change(label, { ...this.work, layers: wholeLayers(layers), layer: Math.min(layer, layers.length - 1) });
  }
  /** Lays the animations out anew, and plays what they make. Keys stay on their frames. */
  setStrips(label: string, strips: readonly Strip[], run: string | null = null): void {
    if (!strips.some((s) => !s.joints)) throw new Error("The main row needs at least one animation.");
    this.change(label, { ...this.work, strips, motion: arrange(this.rig, strips, this.motion.name, this.motion.fps) }, run);
  }
  /** Notes how the animation was put together, without making it anew. */
  keepStrips(strips: readonly Strip[]): void { this.work = { ...this.work, strips }; this.emit("motion"); }
  pickLayer(layer: number): void {
    this.work = { ...this.work, layer };
    this.emit("motion");
  }
  /** Keys every joint that `pose` moves away from what plays now. With `keep`, the poses on other frames stay as they are, also where a joint gets its first key. */
  keyPose(label: string, pose: Pose, only?: ReadonlySet<number>, keep = false): void {
    if (this.preview) throw new Error("Keep or discard the preview before posing.");
    const frame = Math.round(this.frame);
    const now = this.poseAt(frame, new Pose(this.rig));
    let layers = [...this.layers];
    let count = 0;
    const others = keep && this.layers[this.layer]!.mode === "override" ? [...new Set(this.spots.map((s) => s.frame))].filter((f) => f !== frame) : [];
    const were = others.length && others.length <= 40 ? others.map((f) => [f, this.poseAt(f, new Pose(this.rig))] as const) : [];
    const key = (channel: "rot" | "pos" | "face", at: number, value: number[]) => {
      if (!this.layers[this.layer]![channel].has(at)) for (const [f, was] of were) layers = keyBone(layers, this.layer, this.motion, this.rig, channel, at, f, [...was[channel].subarray(at * SIZES[channel], (at + 1) * SIZES[channel])]);
      layers = keyBone(layers, this.layer, this.motion, this.rig, channel, at, frame, value);
      // The last frame of a loop is its first again, so both get the same key.
      const twin = !this.motion.loop || !this.last ? -1 : frame === 0 ? this.last : frame === this.last ? 0 : -1;
      if (twin >= 0) layers = layers.map((l, i) => (i === this.layer ? { ...l, [channel]: new Map(l[channel]).set(at, [...l[channel].get(at)!.filter((k) => k.frame !== twin), { ...l[channel].get(at)!.find((k) => k.frame === frame)!, frame: twin }].sort((x, y) => x.frame - y.frame)) } : l));
      count++;
    };
    for (let b = 0; b < this.rig.size; b++) {
      if (only ? !only.has(b) : this.mask && !this.mask.joints.has(b)) continue;
      const turn = pose.rot.subarray(b * 4, b * 4 + 4);
      const place = pose.pos.subarray(b * 3, b * 3 + 3);
      const dot = turn.reduce((sum, v, k) => sum + v * now.rot[b * 4 + k]!, 0);
      if (only || Math.abs(dot) < 1 - 1e-7) {
        key("rot", b, [...turn]);
      }
      if (place.some((v, k) => Math.abs(v - now.pos[b * 3 + k]!) > 1e-5)) {
        key("pos", b, [...place]);
      }
    }
    pose.face.forEach((v, i) => { if (only ? only.has(faceRow(i)) : Math.abs(v - now.face[i]!) > 1e-4) key("face", i, [v]); });
    if (count) this.setLayers(label, layers);
  }
  private onLayer(label: string, job: (layer: Layer) => Layer, run?: string): void {
    const layers = this.layers.map((l, i) => (i === this.layer ? job(l) : l));
    this.change(label, { ...this.work, layers }, run ?? null);
  }
  /** Every key of the picked layer. */
  get spots(): readonly Spot[] { return spotsOf(this.layers[this.layer]!); }
  dropKeys(spots: readonly Spot[]): void {
    const { last } = this;
    this.onLayer(spots.length === 1 ? "Delete key" : "Delete keys", (l) => {
      // The two ends of a loop got the same key, so they go together.
      const same = (s: Spot, frame: number) => { const at = (f: number) => (["rot", "pos", "face"] as const).map((c) => l[c].get(c === "face" ? s.bone - faceRow(0) : s.bone)?.find((k) => k.frame === f)?.value.join() ?? "").join("|"); return at(frame) === at(s.frame); };
      const twins = !this.motion.loop || !last ? [] : spots.filter((s) => s.frame === 0 || s.frame === last).map((s) => ({ ...s, frame: last - s.frame })).filter((t) => same({ ...t, frame: last - t.frame }, t.frame));
      return dropSpots(l, [...spots, ...twins]);
    });
  }
  moveKeys(spots: readonly Spot[], to: (frame: number) => number, copy = false): void {
    const { last } = this;
    this.onLayer(copy ? "Copy keys" : spots.length === 1 ? "Move key" : "Move keys", (l) => moveSpots(l, spots, (f) => Math.min(last, Math.max(0, Math.round(to(f)))), copy));
  }
  changeLayer(label: string, job: (layer: Layer) => Layer): void { this.onLayer(label, job); }
  /** The keys before and after a frame, on the picked joints or on any, with the poses there. Without keys it takes frames a little away. */
  round(frame: number, reach = 8): Between & { readonly from: number; readonly to: number } {
    const frames = this.spots.filter((s) => !this.picked.size || this.picked.has(s.bone)).map((s) => s.frame);
    const [before, after] = [frames.filter((f) => f < frame), frames.filter((f) => f > frame)];
    const from = before.length ? Math.max(...before) : Math.max(0, frame - reach);
    const to = after.length ? Math.min(...after) : Math.min(this.last, frame + reach);
    const at = (f: number) => this.poseAt(f, new Pose(this.rig));
    return { from, to, before: at(from), now: at(frame), after: at(to), at: to > from ? (frame - from) / (to - from) : 0, sample: (t) => at(from + (to - from) * t) };
  }
  /** Begins an animation with nothing in it: every frame is the same pose. */
  startNew(name: string, frames: number, fps: number, loop: boolean, pose: Pose): void {
    const motion = restMotion(this.rig, name, frames, fps, loop);
    for (let f = 0; f < frames; f++) { motion.pos.set(pose.pos, f * this.rig.size * 3); motion.rot.set(pose.rot, f * this.rig.size * 4); }
    if (pose.face.some(Boolean)) { const face = new Float32Array(frames * FACE.length); for (let f = 0; f < frames; f++) face.set(pose.face, f * FACE.length); (motion as { face?: Float32Array }).face = face; }
    this.frame = 0;
    this.setPlaying(false);
    this.open(motion, `New animation ${name}`);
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
    if (!this.preview && name !== this.motion.name) {
      const [motion, { held }] = [{ ...this.motion, name }, this.work];
      // Hands that were closed on it can still be opened.
      this.work = { ...this.work, motion, held: held.before?.closed === this.motion ? { ...held, before: { ...held.before, closed: motion } } : held };
      this.emit("motion");
    }
    this.say(`Saved "${name}" to My animations.`);
  }
  async forget(saved: SavedMotion): Promise<void> {
    await this.store.remove("motions", saved.id);
    await this.loadSaved();
  }
}
