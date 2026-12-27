import { Quaternion } from "three";
import { type Motion, restMotion, sampleMotion, writeFrame } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/** How a key goes to the next one. */
export type Ease = "smooth" | "linear" | "step";
export type Channel = "rot" | "pos";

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
}

export const newLayer = (name: string, mode: Layer["mode"] = "additive"): Layer => ({
  name, mode, weight: 1, mute: false, solo: false, rot: new Map(), pos: new Map(),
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

/** The keyed value at a frame. Before the first key and after the last, that key's value holds. */
export function valueAt(keys: readonly Key[], frame: number): number[] {
  const after = keys.findIndex((k) => k.frame > frame);
  if (after === 0) return [...keys[0]!.value];
  if (after < 0) return [...keys[keys.length - 1]!.value];
  const a = keys[after - 1]!;
  const b = keys[after]!;
  if (a.ease === "step") return [...a.value];
  let t = (frame - a.frame) / (b.frame - a.frame);
  if (a.ease === "smooth") t = t * t * (3 - 2 * t);
  if (a.value.length === 4) return qa.fromArray(a.value).slerp(qb.fromArray(b.value), t).toArray();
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
  }
  return pose.update();
}

/** Keys a bone on a layer so that, with only the layers under it playing, it lands on `wanted`. */
export function keyBone(
  layers: readonly Layer[], index: number, motion: Motion, rig: Rig,
  channel: Channel, bone: number, frame: number, wanted: readonly number[], ease: Ease = "smooth",
): Layer[] {
  const layer = layers[index];
  if (!layer) throw new Error("Pick a layer to key on.");
  let value = [...wanted];
  if (layer.mode === "additive") {
    const under = applyLayers(layers.slice(0, index), frame, sampleMotion(motion, frame, new Pose(rig)));
    if (channel === "rot") {
      value = new Quaternion().fromArray(under.rot, bone * 4).invert()
        .multiply(new Quaternion().fromArray(wanted)).normalize().toArray();
    } else value = wanted.map((v, k) => v - under.pos[bone * 3 + k]!);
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
