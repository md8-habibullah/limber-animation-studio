import { Quaternion } from "three";
import { type Motion, restMotion, sampleMotion, writeFrame } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/** How a key goes to the next one. */
export type Ease = "smooth" | "linear" | "step" | "in" | "out" | "over";
/** Their names as people read them. */
export const EASES: readonly (readonly [Ease, string])[] = [["smooth", "Smooth"], ["linear", "Even"], ["step", "Hold"], ["in", "Slow start"], ["out", "Slow end"], ["over", "Past and back"]];
/** The part of the way that is done after a part of the time. */
export const easeAt = (ease: Ease, t: number): number => {
  switch (ease) {
    case "smooth": return t * t * (3 - 2 * t);
    case "step": return 0;
    case "in": return t * t * t;
    case "out": return 1 - (1 - t) ** 3;
    // Goes a tenth past its aim and comes back.
    case "over": return 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
    default: return t;
  }
};
/** `face` is keyed by the place of a shape in the list of face shapes, the others by bone. */
export type Channel = "rot" | "pos" | "face";

export interface Key {
  readonly frame: number;
  readonly value: readonly number[];
  readonly ease: Ease;
}

/**
 * Hand edits kept above an animation. An additive layer stores changes from what is under it;
 * an override layer stores the values themselves.
 */
export interface Layer {
  readonly name: string;
  readonly mode: "additive" | "override";
  readonly weight: number;
  readonly mute: boolean;
  readonly solo: boolean;
  readonly rot: ReadonlyMap<number, readonly Key[]>;
  readonly pos: ReadonlyMap<number, readonly Key[]>;
  readonly face: ReadonlyMap<number, readonly Key[]>;
}
/** Layers from before faces could be keyed have no list for them. */
export const wholeLayers = (layers: readonly Layer[]): readonly Layer[] => (layers.every((l) => l.face) ? layers : layers.map((l) => ({ ...l, face: l.face ?? new Map() })));

export const newLayer = (name: string, mode: Layer["mode"] = "additive"): Layer => ({
  name, mode, weight: 1, mute: false, solo: false, rot: new Map(), pos: new Map(), face: new Map(),
});

export function setKey(layer: Layer, channel: Channel, bone: number, key: Key): Layer {
  const keys = (layer[channel].get(bone) ?? []).filter((k) => k.frame !== key.frame);
  const next = new Map(layer[channel]);
  next.set(bone, [...keys, key].sort((a, b) => a.frame - b.frame));
  return { ...layer, [channel]: next };
}

export function removeKey(layer: Layer, channel: Channel, bone: number, frame: number): Layer {
  const next = new Map(layer[channel]);
  const keys = (next.get(bone) ?? []).filter((k) => k.frame !== frame);
  if (keys.length) next.set(bone, keys);
  else next.delete(bone);
  return { ...layer, [channel]: next };
}

const qa = new Quaternion();
const qb = new Quaternion();

/** From one turn to another, and past it when `t` is more than 1. */
function turnBetween(a: readonly number[], b: readonly number[], t: number): number[] {
  qa.fromArray(a);
  qb.fromArray(b);
  if (t <= 1) return qa.slerp(qb, t).toArray();
  const step = qa.clone().invert().multiply(qb);
  return qb.multiply(new Quaternion().slerp(step.w < 0 ? step.set(-step.x, -step.y, -step.z, -step.w) : step, t - 1)).toArray();
}

/** The keyed value at a frame. Before the first key and after the last, that key's value holds. */
export function valueAt(keys: readonly Key[], frame: number): number[] {
  // Halves the list again and again, since long captures have thousands of keys.
  let [after, high] = [0, keys.length];
  while (after < high) { const mid = (after + high) >> 1; if (keys[mid]!.frame > frame) high = mid; else after = mid + 1; }
  if (after === 0) return [...keys[0]!.value];
  if (after === keys.length) return [...keys[keys.length - 1]!.value];
  const a = keys[after - 1]!;
  const b = keys[after]!;
  if (a.ease === "step") return [...a.value];
  const t = easeAt(a.ease, (frame - a.frame) / (b.frame - a.frame));
  if (a.value.length === 4) return turnBetween(a.value, b.value, t);
  return a.value.map((v, i) => v + (b.value[i]! - v) * t);
}

const playing = (layers: readonly Layer[]): readonly Layer[] => {
  const solo = layers.some((l) => l.solo);
  return layers.filter((l) => !l.mute && l.weight > 0 && (!solo || l.solo));
};

/** Plays layers, bottom first, over the pose they are given. */
export function applyLayers(layers: readonly Layer[], frame: number, pose: Pose): Pose {
  for (const layer of playing(layers)) {
    const { weight } = layer;
    for (const [bone, keys] of layer.rot) {
      qa.fromArray(valueAt(keys, frame));
      const value = qa.clone();
      const under = new Quaternion().fromArray(pose.rot, bone * 4);
      const full = layer.mode === "additive" ? under.clone().multiply(value) : value;
      under.slerp(full, weight).normalize().toArray(pose.rot, bone * 4);
    }
    for (const [bone, keys] of layer.pos) {
      valueAt(keys, frame).forEach((v, k) => {
        const at = bone * 3 + k;
        const under = pose.pos[at]!;
        pose.pos[at] = under + (layer.mode === "additive" ? v : v - under) * weight;
      });
    }
    for (const [shape, keys] of layer.face) {
      const v = valueAt(keys, frame)[0]!;
      const under = pose.face[shape]!;
      pose.face[shape] = Math.min(1, Math.max(0, under + (layer.mode === "additive" ? v : v - under) * weight));
    }
  }
  return pose.update();
}

/** Keys a bone on a layer so that it lands on `wanted`, with what the layers above add to it. */
export function keyBone(
  layers: readonly Layer[], index: number, motion: Motion, rig: Rig,
  channel: Channel, bone: number, frame: number, wanted: readonly number[], ease: Ease = "smooth",
): Layer[] {
  const layer = layers[index];
  if (!layer) throw new Error("Pick a layer to key on.");
  // What is added above comes on top again, so it is taken off first. A layer above that replaces the joint hides it.
  let aim = [...wanted];
  const above = playing(layers).filter((l) => layers.indexOf(l) > index && l.mode === "additive");
  for (const over of above.reverse()) {
    const keys = over[channel].get(bone);
    if (!keys) continue;
    const added = valueAt(keys, frame);
    aim = channel === "rot"
      ? new Quaternion().fromArray(aim).multiply(new Quaternion().slerp(new Quaternion().fromArray(added), over.weight).invert()).normalize().toArray()
      : aim.map((v, k) => v - added[k]! * over.weight);
  }
  let value = aim;
  if (layer.mode === "additive") {
    const under = applyLayers(layers.slice(0, index), frame, sampleMotion(motion, frame, new Pose(rig)));
    if (channel === "rot") {
      value = new Quaternion().fromArray(under.rot, bone * 4).invert()
        .multiply(new Quaternion().fromArray(aim)).normalize().toArray();
    } else if (channel === "face") value = [aim[0]! - under.face[bone]!];
    else value = aim.map((v, k) => v - under.pos[bone * 3 + k]!);
  }
  return layers.map((l, i) => (i === index ? setKey(l, channel, bone, { frame, value, ease }) : l));
}

/** The animation with its layers folded in, frame by frame. */
export function flatten(rig: Rig, motion: Motion, layers: readonly Layer[], name = motion.name): Motion {
  const out = { ...restMotion(rig, name, motion.frames, motion.fps), loop: motion.loop };
  const pose = new Pose(rig);
  for (let f = 0; f < motion.frames; f++) {
    // Sampled without looping, so the last frame is the clip's own and not the first again.
    sampleMotion({ ...motion, loop: false }, f, pose);
    writeFrame(out, f, applyLayers(layers, f, pose));
  }
  return out;
}

/** Moves everything keyed on a bone at one frame to another. A key already there is replaced. */
export function moveKeys(layer: Layer, bone: number, from: number, to: number): Layer {
  let out = layer;
  if (from === to) return out;
  for (const channel of ["rot", "pos"] as const) {
    const key = layer[channel].get(bone)?.find((k) => k.frame === from);
    if (key) out = setKey(removeKey(out, channel, bone, from), channel, bone, { ...key, frame: to });
  }
  return out;
}
export function easeKeys(layer: Layer, bone: number, frame: number, ease: Ease): Layer {
  let out = layer;
  for (const channel of ["rot", "pos"] as const) {
    const key = layer[channel].get(bone)?.find((k) => k.frame === frame);
    if (key) out = setKey(out, channel, bone, { ...key, ease });
  }
  return out;
}
