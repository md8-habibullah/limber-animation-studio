import { Vector3 } from "three";
import { FACE, type FaceShape, faceOf, shapeAt } from "../core/face";
import type { Humanoid } from "../core/humanoid";
import { type Key, type Layer, newLayer } from "../core/layers";
import type { Pose } from "../core/pose";

/* Ready expressions, blinking, a look that follows something, and lips that move with a sound. */

const pair = (name: string, v: number): Partial<Record<FaceShape, number>> => ({ [`${name}Left`]: v, [`${name}Right`]: v });
export const EXPRESSIONS = {
  neutral: ["Neutral", {}],
  happy: ["Happy", { ...pair("mouthSmile", 0.85), ...pair("cheekSquint", 0.6), ...pair("eyeSquint", 0.35), ...pair("mouthDimple", 0.2), browInnerUp: 0.12 }],
  laughing: ["Laughing", { ...pair("mouthSmile", 0.9), jawOpen: 0.55, ...pair("cheekSquint", 0.9), ...pair("eyeSquint", 0.8), ...pair("mouthUpperUp", 0.4), ...pair("browOuterUp", 0.25) }],
  sad: ["Sad", { ...pair("mouthFrown", 0.75), browInnerUp: 0.85, ...pair("eyeSquint", 0.25), mouthShrugLower: 0.45, ...pair("eyeLookDown", 0.3) }],
  angry: ["Angry", { ...pair("browDown", 0.95), ...pair("eyeSquint", 0.45), ...pair("noseSneer", 0.5), ...pair("mouthPress", 0.6), ...pair("mouthFrown", 0.35), jawForward: 0.2 }],
  surprised: ["Surprised", { ...pair("eyeWide", 0.95), browInnerUp: 0.8, ...pair("browOuterUp", 0.9), jawOpen: 0.45, mouthFunnel: 0.3 }],
  afraid: ["Afraid", { ...pair("eyeWide", 0.85), browInnerUp: 1, ...pair("browDown", 0.2), ...pair("mouthStretch", 0.75), jawOpen: 0.18, ...pair("mouthLowerDown", 0.35) }],
  disgusted: ["Disgusted", { ...pair("noseSneer", 0.95), ...pair("browDown", 0.55), ...pair("eyeSquint", 0.5), ...pair("mouthUpperUp", 0.55), ...pair("mouthFrown", 0.45), mouthShrugLower: 0.4 }],
  tired: ["Tired", { ...pair("eyeBlink", 0.45), browInnerUp: 0.25, ...pair("mouthFrown", 0.2), jawOpen: 0.06 }],
  thinking: ["Thinking", { browDownLeft: 0.55, browOuterUpRight: 0.6, mouthPucker: 0.35, mouthLeft: 0.4, ...pair("eyeLookUp", 0.45), eyeLookOutLeft: 0.35, eyeLookInRight: 0.35 }],
  wink: ["Wink", { eyeBlinkLeft: 1, cheekSquintLeft: 0.6, mouthSmileLeft: 0.65, mouthSmileRight: 0.3, browOuterUpRight: 0.3 }],
  kiss: ["Kiss", { mouthPucker: 1, ...pair("eyeBlink", 0.5), mouthFunnel: 0.15 }],
} as const satisfies Record<string, readonly [string, Partial<Record<FaceShape, number>>]>;
export type Expression = keyof typeof EXPRESSIONS;
export const expressionOf = (name: Expression, strength = 1): Float32Array => faceOf(EXPRESSIONS[name][1] as Partial<Record<FaceShape, number>>).map((v) => Math.min(1, v * strength));

/** The sliders, as a person looks for them. */
export const FACE_GROUPS: readonly (readonly [name: string, shapes: readonly FaceShape[]])[] = [
  ["Eyes", FACE.filter((n) => n.startsWith("eye"))], ["Brows", FACE.filter((n) => n.startsWith("brow"))],
  ["Mouth", FACE.filter((n) => n.startsWith("mouth"))], ["Jaw, cheeks, nose and tongue", FACE.filter((n) => /^(jaw|cheek|nose|tongue)/.test(n))],
];

const put = (keys: Map<number, Key[]>, shape: FaceShape, frame: number, v: number, ease: Key["ease"] = "smooth") => {
  const at = shapeAt(shape);
  const list = keys.get(at) ?? [];
  if (list.at(-1)?.frame === frame) list.pop();
  list.push({ frame, value: [v], ease });
  keys.set(at, list);
};
const layerOf = (name: string, face: Map<number, Key[]>): Layer => ({ ...newLayer(name), face });

/** Blinks now and then, never quite evenly, and the same way each time it is made. On a loop none lies over the seam. */
export function blinking(frames: number, fps: number, every = 3.5): Layer {
  const keys = new Map<number, Key[]>();
  let seed = 7;
  const chance = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const [shut, open] = [Math.max(1, Math.round(0.07 * fps)), Math.max(2, Math.round(0.15 * fps))];
  for (let at = Math.round(every * fps * (0.25 + 0.3 * chance())); at + shut + open < frames - 1; at += Math.max(shut + open + 2, Math.round(every * fps * (0.55 + 0.9 * chance()))))
    for (const shape of ["eyeBlinkLeft", "eyeBlinkRight"] as const) { put(keys, shape, at, 0); put(keys, shape, at + shut, 1); put(keys, shape, at + shut + open, 0); }
  if (!keys.size) {
    // Too short for the rhythm, so it blinks once in its middle.
    const at = Math.max(0, Math.round((frames - 1) / 2) - shut);
    if (frames > shut + open + 2) for (const shape of ["eyeBlinkLeft", "eyeBlinkRight"] as const) { put(keys, shape, at, 0); put(keys, shape, at + shut, 1); put(keys, shape, at + shut + open, 0); }
  }
  return layerOf("Blinking", keys);
}

/** How strongly the eyes turn to look along a way, as seen from the head: to its left, up, forward. */
export function lookWay(way: Vector3): Partial<Record<FaceShape, number>> {
  const left = Math.atan2(way.x, Math.max(way.z, 1e-3)) / 0.5;
  const up = Math.atan2(way.y, Math.hypot(way.x, way.z)) / 0.4;
  const part = (v: number) => Math.min(1, Math.max(0, v));
  return {
    eyeLookOutLeft: part(left), eyeLookInLeft: part(-left), eyeLookInRight: part(left), eyeLookOutRight: part(-left),
    eyeLookUpLeft: part(up), eyeLookUpRight: part(up), eyeLookDownLeft: part(-up), eyeLookDownRight: part(-up),
  };
}
/** Where a point is as seen from the eyes on a pose: to the head's left, up, forward. */
export function fromEyes(body: Humanoid, pose: Pose, rest: Pose, point: Vector3): Vector3 {
  const head = body.need("head");
  // The head's own turn away from how it is at rest, when it looks ahead.
  const turn = pose.getWorldRot(head).multiply(rest.getWorldRot(head).invert());
  const tall = rest.getWorldPos(head).y;
  const eyes = pose.getWorldPos(head).add(new Vector3(0, 0.08 * tall, 0.05 * tall).applyQuaternion(turn));
  return point.clone().sub(eyes).applyQuaternion(turn.invert());
}
/** Lets the eyes follow a point that may move, with a key every few frames. */
export function following(body: Humanoid, poses: (frame: number) => Pose, rest: Pose, frames: number, point: (frame: number, pose: Pose) => Vector3, every = 3): Layer {
  const keys = new Map<number, Key[]>();
  for (let f = 0; ; f = Math.min(f + every, frames - 1)) {
    const pose = poses(f);
    for (const [shape, v] of Object.entries(lookWay(fromEyes(body, pose, rest, point(f, pose))))) put(keys, shape as FaceShape, f, v, "linear");
    if (f === frames - 1) break;
  }
  return layerOf("Eyes", keys);
}

/**
 * Lips for a voice. It listens for how loud each moment is, and whether low, middle or high tones carry
 * it: open sounds such as "ah" are strong in the middle, "oo" and "oh" low, "ee" and "s" high.
 * This moves a mouth believably. It does not know which words are said.
 */
export function speaking(sound: Float32Array, rate: number, begins: number, frames: number, fps: number, strength = 1): Layer {
  const keys = new Map<number, Key[]>();
  const long = Math.round(rate / fps);
  const bands = [[180, 520], [520, 1100], [1100, 2300], [2300, 5200]] as const;
  const seen: { loud: number; parts: number[] }[] = [];
  for (let f = 0; f < frames; f++) {
    const from = Math.round(((f - begins) / fps) * rate - long * 0.25);
    const wide = Math.round(long * 1.5);
    let loud = 0;
    let n = 0;
    for (let i = Math.max(0, from); i < Math.min(sound.length, from + wide); i++) { loud += sound[i]! ** 2; n++; }
    // The strength of a few tones in each band says enough about it.
    const parts = bands.map(([low, high]) => {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = 2 * Math.cos((2 * Math.PI * low * (high / low) ** ((k + 0.5) / 4)) / rate);
        let [a, b] = [0, 0];
        for (let i = Math.max(0, from); i < Math.min(sound.length, from + wide); i++) { const c = sound[i]! + w * a - b; b = a; a = c; }
        sum += Math.sqrt(Math.max(0, a * a + b * b - w * a * b));
      }
      return sum / Math.max(n, 1);
    });
    seen.push({ loud: Math.sqrt(loud / Math.max(n, 1)), parts });
  }
  const order = seen.map((s) => s.loud).filter((v) => v > 1e-4).sort((a, b) => a - b);
  if (!order.length) throw new Error("The sound is silent while this animation plays. Drag it on the timeline to where it should be heard.");
  const [quiet, full] = [Math.min(order[Math.floor(order.length * 0.1)]!, order[Math.floor(order.length * 0.9)]! * 0.25), order[Math.floor(order.length * 0.9)]!];
  const wanted = seen.map(({ loud, parts }) => {
    const open = Math.min(1, Math.max(0, (loud - quiet) / Math.max(full - quiet, 1e-6))) ** 0.75;
    const all = parts.reduce((a, b) => a + b, 0) || 1;
    const [low, middle, high, hiss] = parts.map((p) => p / all) as [number, number, number, number];
    const rounded = Math.min(1, Math.max(0, (low - 0.45) * 2.4));
    const spread = Math.min(1, Math.max(0, (high + hiss * 1.2 - 0.32) * 2));
    return { jawOpen: open * (0.38 + 0.45 * middle + 0.12 * low) * (1 - 0.6 * Math.min(1, hiss * 1.6)), mouthFunnel: open * rounded * 0.55, mouthPucker: open * rounded * 0.45, stretch: open * spread * 0.5, lowerDown: open * (0.15 + 0.25 * spread), closed: open < 0.06 ? 0.25 : 0 };
  });
  // Lips are a little ahead of the sound, and never jump.
  const calm = (name: keyof (typeof wanted)[number]) => wanted.map((_, f) => [-1, 0, 1, 2].reduce((sum, d, k) => sum + (wanted[Math.min(frames - 1, Math.max(0, f + d))]![name]) * [0.2, 0.35, 0.3, 0.15][k]!, 0) * strength);
  const lines: [FaceShape[], number[]][] = [[["jawOpen"], calm("jawOpen")], [["mouthFunnel"], calm("mouthFunnel")], [["mouthPucker"], calm("mouthPucker")], [["mouthStretchLeft", "mouthStretchRight"], calm("stretch")], [["mouthLowerDownLeft", "mouthLowerDownRight"], calm("lowerDown")], [["mouthPressLeft", "mouthPressRight"], calm("closed")]];
  for (const [shapes, line] of lines) for (const shape of shapes) line.forEach((v, f) => {
    // Only where the line bends does it need a key.
    if (f && f < frames - 1 && Math.abs(line[f - 1]! + line[f + 1]! - 2 * v) < 0.008 && Math.abs(line[f - 1]! - v) < 0.02) return;
    put(keys, shape, f, Math.min(1, Math.max(0, v)), "linear");
  });
  return layerOf("Speaking", keys);
}
