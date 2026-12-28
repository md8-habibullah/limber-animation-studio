import { Quaternion } from "three";
import { mixPoses } from "./blend";
import { FACE, FACE_JOINT } from "./face";
import { type Channel, type Ease, type Key, type Layer, newLayer, valueAt } from "./layers";
import { type Motion, sampleMotion, writeFrame } from "./motion";
import { everyJoint, putPart } from "./part";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/* What animators do between two key poses, and with the timing of keys. */

export const TWEENS = ["breakdown", "neighbor", "ease", "push", "rest"] as const;
export type Tween = (typeof TWEENS)[number];
export const TWEEN_NAMES: Readonly<Record<Tween, readonly [name: string, less: string, more: string, about: string]>> = {
  breakdown: ["Breakdown", "Like the key before", "Like the key after", "Makes a pose between the key before and the key after"],
  neighbor: ["Toward a neighbor", "Key before", "Key after", "Moves this pose toward the key before or the key after"],
  ease: ["Ease", "Later", "Earlier", "Takes a pose from the way between the keys, a little later or earlier"],
  push: ["Push and pull", "Softer", "Stronger", "Makes what is special about this pose weaker or stronger"],
  rest: ["Toward the resting pose", "Away", "Resting", "Moves this pose toward how the character stands at rest"],
};

/** The poses round a frame: the one before it, the one on it and the one after it. */
export interface Between { readonly before: Pose; readonly now: Pose; readonly after: Pose; /** How far the frame is from one to the other. */ readonly at: number; readonly sample: (t: number) => Pose }

/**
 * The pose a tool makes. `amount` goes from -1 to 1, and 0 leaves the pose alone, except for
 * `breakdown`, where -1 is the pose before, 0 the middle and 1 the pose after.
 */
export function tween(rig: Rig, kind: Tween, amount: number, { before, now, after, at, sample }: Between): Pose {
  const out = new Pose(rig);
  if (kind === "breakdown") return mixPoses(before, after, (amount + 1) / 2, out);
  if (kind === "neighbor") return mixPoses(now, amount < 0 ? before : after, Math.abs(amount), out);
  if (kind === "ease") return out.copy(sample(amount < 0 ? at * (1 + amount) : at + (1 - at) * amount));
  if (kind === "rest") return away(out, now, new Pose(rig), amount);
  return away(out, now, mixPoses(before, after, at, new Pose(rig)), -amount);
}
/** Toward another pose, or past `now` away from it when `t` is less than 0. */
function away(out: Pose, now: Pose, from: Pose, t: number): Pose {
  if (t >= 0) return mixPoses(now, from, t, out);
  out.copy(now);
  const [a, b, step] = [new Quaternion(), new Quaternion(), new Quaternion()];
  for (let i = 0; i < out.rig.size; i++) {
    a.fromArray(from.rot, i * 4);
    b.fromArray(now.rot, i * 4);
    step.copy(a).invert().multiply(b);
    if (step.w < 0) step.set(-step.x, -step.y, -step.z, -step.w);
    const angle = 2 * Math.acos(Math.min(1, step.w));
    if (angle > 1e-4) {
      const s = Math.sin(angle / 2);
      const more = Math.min(angle * (1 - t), Math.PI * 0.98);
      const k = Math.sin(more / 2) / s;
      step.set(step.x * k, step.y * k, step.z * k, Math.cos(more / 2));
      a.multiply(step).normalize().toArray(out.rot, i * 4);
    }
    for (let k = i * 3; k < i * 3 + 3; k++) out.pos[k] = now.pos[k]! + (now.pos[k]! - from.pos[k]!) * -t;
  }
  for (let k = 0; k < out.face.length; k++) out.face[k] = Math.min(1, Math.max(0, now.face[k]! + (now.face[k]! - from.face[k]!) * -t));
  return out.update();
}

/** Plays these joints some frames later, or earlier when `by` is less than 0. A loop goes round, anything else holds its ends. */
export function shiftTime(rig: Rig, motion: Motion, joints: ReadonlySet<number> | null, by: number): Motion {
  const out = { ...motion, pos: motion.pos.slice(), rot: motion.rot.slice(), ...(motion.face && { face: motion.face.slice() }) };
  const [now, then] = [new Pose(rig), new Pose(rig)];
  const all = joints ?? everyJoint(rig);
  for (let f = 0; f < motion.frames; f++) {
    sampleMotion({ ...motion, loop: false }, f, now);
    sampleMotion(motion, f - by, then);
    writeFrame(out, f, putPart(now, then, all));
  }
  return out;
}

/** Holds every pose for `every` frames, as drawn animation does. The last frame stays, so a loop still closes. */
export function holdFrames(rig: Rig, motion: Motion, every: number, joints: ReadonlySet<number> | null = null): Motion {
  if (every < 2) return motion;
  const out = { ...motion, pos: motion.pos.slice(), rot: motion.rot.slice(), ...(motion.face && { face: motion.face.slice() }) };
  const [now, held] = [new Pose(rig), new Pose(rig)];
  const all = joints ?? everyJoint(rig);
  for (let f = 0; f < motion.frames - 1; f++) {
    sampleMotion({ ...motion, loop: false }, f - (f % every), held);
    writeFrame(out, f, putPart(sampleMotion({ ...motion, loop: false }, f, now), held, all));
  }
  return out;
}

const apart = (channel: Channel, a: readonly number[], b: readonly number[]): number =>
  channel === "face" ? Math.abs(a[0]! - b[0]!) : channel === "pos" ? Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
    : 2 * Math.acos(Math.min(1, Math.abs(a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!)));

/** The fewest frames whose values, joined evenly, stay this close to all the others. */
function thin(channel: Channel, values: readonly (readonly number[])[], near: number): number[] {
  const last = values.length - 1;
  const keep = new Set([0, last]);
  const work: [number, number][] = [[0, last]];
  while (work.length) {
    const [a, b] = work.pop()!;
    if (b - a < 2) continue;
    const ends: Key[] = [{ frame: a, value: values[a]!, ease: "linear" }, { frame: b, value: values[b]!, ease: "linear" }];
    let [far, at] = [near, -1];
    for (let f = a + 1; f < b; f++) {
      const d = apart(channel, valueAt(ends, f), values[f]!);
      if (d > far) [far, at] = [d, f];
    }
    if (at < 0) continue;
    keep.add(at);
    work.push([a, at], [at, b]);
  }
  return [...keep].sort((a, b) => a - b);
}

/**
 * Makes keys of an animation that has a pose on every frame, so it can be changed key by key. No joint
 * ends up further from what it did than `degrees`, or `metres` for those that move.
 */
export function keysFromMotion(rig: Rig, motion: Motion, degrees = 1.5, metres = 0.004, joints: ReadonlySet<number> | null = null): Layer {
  const [rot, pos] = [new Map<number, Key[]>(), new Map<number, Key[]>()];
  const rest = new Pose(rig);
  for (let b = 0; b < rig.size; b++) {
    if (joints && !joints.has(b)) continue;
    for (const [channel, size, near, into] of [["rot", 4, degrees * (Math.PI / 180), rot], ["pos", 3, metres, pos]] as const) {
      const from = channel === "rot" ? motion.rot : motion.pos;
      const values = Array.from({ length: motion.frames }, (_, f) => [...from.subarray((f * motion.bones + b) * size, (f * motion.bones + b + 1) * size)]);
      const still = [...rest[channel].subarray(b * size, b * size + size)];
      // A joint that never leaves its place at rest needs no keys.
      const slack = channel === "rot" ? 1e-3 : 1e-4;
      if (values.every((v) => apart(channel, v, still) < slack)) continue;
      const frames = values.every((v) => apart(channel, v, values[0]!) < slack) ? [0] : thin(channel, values, near);
      into.set(b, frames.map((frame) => ({ frame, value: values[frame]!, ease: "linear" as const })));
    }
  }
  const face = new Map<number, Key[]>();
  if (motion.face && (!joints || joints.has(FACE_JOINT))) FACE.forEach((_, i) => {
    const values = Array.from({ length: motion.frames }, (_, f) => [motion.face![f * FACE.length + i]!]);
    if (values.some(([v]) => v! > 1e-3)) face.set(i, thin("face", values, 0.02).map((frame) => ({ frame, value: values[frame]!, ease: "linear" as const })));
  });
  return { ...newLayer("Keys", "override"), rot, pos, face };
}

/** Takes keys away that change nothing, or less than this. The first and the last of a joint stay. */
export function cleanKeys(layer: Layer, degrees = 0.2, metres = 0.0005): Layer {
  const clean = (channel: Channel, near: number) => new Map([...layer[channel]].map(([bone, keys]) => {
    let kept = [...keys];
    for (let n = kept.length - 2; n > 0; n--) {
      const without = kept.filter((_, i) => i !== n);
      // Every frame the key had a say in has to stay as it was.
      const [a, b] = [kept[n - 1]!.frame, kept[n + 1]!.frame];
      let same = true;
      for (let f = a; f <= b && same; f++) same = apart(channel, valueAt(kept, f), valueAt(without, f)) <= near;
      if (same) kept = without;
    }
    if (kept.length === 2 && apart(channel, kept[0]!.value, kept[1]!.value) <= near) kept = [kept[0]!];
    return [bone, kept] as const;
  }));
  return { ...layer, rot: clean("rot", degrees * (Math.PI / 180)), pos: clean("pos", metres), face: clean("face", 0.005) };
}
export const countKeys = (layer: Layer): number => [...layer.rot.values(), ...layer.pos.values(), ...layer.face.values()].reduce((sum, k) => sum + k.length, 0);

/** A row of the timeline: a joint by its number, or a face shape as a number below -1. */
export const faceRow = (shape: number): number => -2 - shape;
export const shapeOfRow = (row: number): number | null => (row < -1 ? -2 - row : null);
/** One key on the timeline: a row and a frame, with whatever is keyed there. */
export interface Spot { readonly bone: number; readonly frame: number }
const rowOf = (channel: Channel, at: number): number => (channel === "face" ? faceRow(at) : at);
export const spotId = (s: Spot): string => `${s.bone}:${s.frame}`;

/** Moves keys to other frames. One that lands on a key that was not picked takes its place. */
export function moveSpots(layer: Layer, spots: readonly Spot[], to: (frame: number) => number, copy = false): Layer {
  const picked = new Set(spots.map(spotId));
  const move = (channel: Channel) => new Map([...layer[channel]].map(([bone, keys]) => {
    const row = rowOf(channel, bone);
    const going = keys.filter((k) => picked.has(`${row}:${k.frame}`)).map((k) => ({ ...k, frame: to(k.frame) }));
    if (!going.length) return [bone, keys] as const;
    const taken = new Set(going.map((k) => k.frame));
    const stay = keys.filter((k) => (copy || !picked.has(`${row}:${k.frame}`)) && !taken.has(k.frame));
    // Two that land on the same frame become one: the later wins.
    return [bone, [...stay, ...new Map(going.map((k) => [k.frame, k])).values()].sort((a, b) => a.frame - b.frame)] as const;
  }));
  return { ...layer, rot: move("rot"), pos: move("pos"), face: move("face") };
}
export function dropSpots(layer: Layer, spots: readonly Spot[]): Layer {
  const picked = new Set(spots.map(spotId));
  const drop = (channel: Channel) => new Map([...layer[channel]].map(([bone, keys]) => [bone, keys.filter((k) => !picked.has(`${rowOf(channel, bone)}:${k.frame}`))] as const).filter(([, keys]) => keys.length));
  return { ...layer, rot: drop("rot"), pos: drop("pos"), face: drop("face") };
}
/** Changes how these keys go on to the next. */
export function easeSpots(layer: Layer, spots: readonly Spot[], ease: Ease): Layer {
  const picked = new Set(spots.map(spotId));
  const set = (channel: Channel) => new Map([...layer[channel]].map(([bone, keys]) => [bone, keys.map((k) => (picked.has(`${rowOf(channel, bone)}:${k.frame}`) ? { ...k, ease } : k))] as const));
  return { ...layer, rot: set("rot"), pos: set("pos"), face: set("face") };
}
/** Every key of a layer. */
export const spotsOf = (layer: Layer): Spot[] => {
  const seen = new Map<string, Spot>();
  for (const channel of ["rot", "pos", "face"] as const) for (const [bone, keys] of layer[channel]) for (const { frame } of keys) { const s = { bone: rowOf(channel, bone), frame }; seen.set(spotId(s), s); }
  return [...seen.values()];
};
