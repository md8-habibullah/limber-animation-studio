import { Quaternion, Vector3 } from "three";
import { standing } from "../core/blend";
import { Humanoid, type Side } from "../core/humanoid";
import { solveLimb } from "../core/ik";
import { applyLayers, type Ease, type Key, type Layer, newLayer, valueAt } from "../core/layers";
import { type Motion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";
import { type HandShape, handShape } from "./weapons";

/*
 * Posing in words about a body instead of numbers about bones: "forward", "out", "bend". Every
 * skeleton turns its bones about other axes, but forward is the same for all of them.
 */

/** How a part changes from where it is. Degrees and metres, by the body's own left and forward. */
export interface Change {
  readonly forward?: number;
  readonly out?: number;
  readonly twist?: number;
  readonly bend?: number;
  readonly move?: readonly number[];
  readonly to?: readonly number[];
  /** Hands: the shape the fingers make, whatever they did before. */
  readonly fingers?: HandShape;
}
export interface PoseKey { readonly frame: number; readonly parts: Readonly<Record<string, Change | undefined>> }

/** Plain names of parts, and what the code calls them. */
const PART: Record<string, string> = {
  hips: "pelvis", neck: "neck", head: "head", shoulder: "clavicle", upper_arm: "upperarm", lower_arm: "lowerarm", hand: "hand",
  upper_leg: "thigh", lower_leg: "calf", foot: "foot", toes: "toe",
};
const ORDER = ["hips", "back", "neck", "head", ...["shoulder", "upper_arm", "lower_arm", "hand", "upper_leg", "lower_leg", "foot", "toes"].flatMap((p) => [`${p}_l`, `${p}_r`])];
const RAD = Math.PI / 180;
const UP = new Vector3(0, 1, 0);

const partOf = (plain: string): string => {
  const [, name, side] = /^(.+?)(?:_([lr]))?$/.exec(plain)!;
  return `${PART[name!] ?? name}${side ? `_${side}` : ""}`;
};
export const plainPart = (part: string): string => {
  const [, name, side] = /^(.+?)(?:_([lr]))?$/.exec(part)!;
  return `${Object.entries(PART).find(([, p]) => p === name)?.[0] ?? name}${side ? `_${side}` : ""}`;
};

/** Changes a pose the way `parts` says. Feet stay on their spots when only the hips are moved. */
export function changePose(body: Humanoid, pose: Pose, parts: PoseKey["parts"]): Pose {
  const { rig } = body;
  const { place: under, yaw } = standing(body, pose);
  const left = new Vector3(1, 0, 0).applyAxisAngle(UP, yaw);
  const ahead = new Vector3(0, 0, 1).applyAxisAngle(UP, yaw);
  const away = ([x, y, z]: readonly number[]) => left.clone().multiplyScalar(x!).addScaledVector(UP, y!).addScaledVector(ahead, z!);
  const turn = (bone: number, axis: Vector3, degrees: number) => {
    if (degrees) pose.setWorldRot(bone, pose.getWorldRot(bone).premultiply(new Quaternion().setFromAxisAngle(axis, degrees * RAD)));
  };
  /** Where the far end of a bone lies from its joint. */
  const along = (part: string, bone: number): Vector3 => {
    const [name, side] = part.split("_") as [string, string | undefined];
    const next: Record<string, string> = { clavicle: "upperarm", upperarm: "lowerarm", lowerarm: "hand", hand: "middle1", thigh: "calf", calf: "foot", foot: "toe" };
    let to = next[name] ? body.find(`${next[name]}_${side}`) : -1;
    if (to < 0) to = rig.bones.findIndex((b) => b.parent === bone);
    const way = to < 0 ? ahead.clone() : pose.getWorldPos(to).sub(pose.getWorldPos(bone));
    return way.lengthSq() < 1e-8 ? ahead.clone() : way.normalize();
  };
  /** The axis that swings `way` toward `goal`. When it lies along the goal already, `spare` goes on past it. */
  const toward = (way: Vector3, goal: Vector3, spare: Vector3) => {
    const axis = way.clone().cross(goal);
    return axis.length() > 0.35 ? axis.normalize() : spare;
  };

  const feet = (["l", "r"] as const).map((s) => ({ s, limb: body.leg(s), at: pose.getWorldPos(body.need(`foot_${s}`)) }));
  const planted = parts.hips ? feet.filter(({ s }) => !["upper_leg", "lower_leg"].some((p) => parts[`${p}_${s}`])) : [];
  // Goals are measured before anything moves, so "20 cm up" means from where the hand was.
  const goals = (["l", "r"] as const).flatMap((s) => (["hand", "foot"] as const).flatMap((p) => {
    const set = parts[`${p}_${s}`];
    if (!set?.move && !set?.to) return [];
    const limb = p === "hand" ? body.arm(s) : body.leg(s);
    return [{ name: `${p}_${s}`, limb, at: set.to ? under.clone().add(away(set.to)) : pose.getWorldPos(limb.end).add(away(set.move!)) }];
  }));

  for (const plain of ORDER) {
    const set = parts[plain];
    if (!set) continue;
    if (set.move && !/^(hips|hand|foot)/.test(plain)) throw new Error(`"move" works for hips, hands and feet. For "${plain}", use forward, out, twist${/^lower/.test(plain) ? " or bend" : ""}.`);
    if (set.to && !/^(hand|foot)/.test(plain)) throw new Error(`"to" works for hands and feet, and not for "${plain}".`);
    if (set.bend !== undefined && !/^lower/.test(plain)) throw new Error(`"bend" works for lower_arm and lower_leg, and not for "${plain}". Use forward, out or twist.`);
    if (set.fingers && !/^hand/.test(plain)) throw new Error(`"fingers" works for hand_l and hand_r, and not for "${plain}".`);
    const { forward = 0, out = 0, twist = 0, bend = 0 } = set;
    if (plain === "back") {
      if (!body.spine.length) throw new Error("This skeleton has no bones in its back. Use hips, neck or head.");
      for (const b of body.spine) { const n = body.spine.length; turn(b, left, forward / n); turn(b, ahead, -out / n); turn(b, UP, twist / n); }
      continue;
    }
    const part = partOf(plain);
    const bone = body.find(part);
    if (bone < 0) throw new Error(`This skeleton has no "${plain}".`);
    if (!/_[lr]$/.test(plain)) {
      if (plain === "hips" && set.move) pose.setWorldPos(bone, pose.getWorldPos(bone).add(away(set.move)));
      turn(bone, left, forward);
      turn(bone, ahead, -out);
      turn(bone, UP, twist);
      continue;
    }
    const side = plain.at(-1) as Side;
    const sign = side === "l" ? 1 : -1;
    const tip = /^(hand|foot|toes)/.test(plain);
    if (forward) { const way = along(part, bone); turn(bone, tip ? toward(way, UP, toward(way, ahead, left.clone().negate())) : toward(way, ahead, left.clone().negate()), forward); }
    if (out) turn(bone, toward(along(part, bone), left.clone().multiplyScalar(sign), ahead.clone().multiplyScalar(sign)), out);
    if (twist) turn(bone, along(part, bone), sign * twist);
    if (set.fingers) {
      const joints = handShape(rig, side, set.fingers);
      if (!joints.length) throw new Error("This skeleton has no fingers.");
      for (const [joint, turned] of joints) turned.toArray(pose.rot, joint * 4);
      pose.update(bone);
    }
    if (bend) {
      const limb = plain.startsWith("lower_arm") ? body.arm(side) : body.leg(side);
      const [a, b, c] = [limb.upper, limb.lower, limb.end].map((i) => pose.getWorldPos(i)) as [Vector3, Vector3, Vector3];
      const [upper, lower] = [b.clone().sub(a).normalize(), c.sub(b).normalize()];
      const hinge = upper.clone().cross(lower);
      const now = Math.atan2(hinge.length(), upper.dot(lower)) / RAD;
      const inward = limb.bend.clone().negate().applyAxisAngle(UP, yaw);
      const axis = hinge.length() > 0.12 ? hinge.normalize() : toward(lower, inward, left.clone().multiplyScalar(limb.bend.z));
      turn(bone, axis, Math.min(Math.max(now + bend, 0), 155) - now);
    }
  }
  for (const { s, limb, at } of planted) if (!goals.some((g) => g.name === `foot_${s}`)) solveLimb(pose, limb, at);
  for (const { name, limb, at } of goals) {
    const wrist = pose.rot.slice(limb.end * 4, limb.end * 4 + 4);
    solveLimb(pose, limb, at);
    // A foot stays as it is to the floor. A hand goes along with its forearm, or the wrist would hang.
    if (name.startsWith("hand")) { pose.rot.set(wrist, limb.end * 4); pose.update(limb.end); }
  }
  return pose;
}

export interface LayerOptions {
  readonly name: string;
  /** Frames to fade in before a bone's first key and out after its last. */
  readonly fade: number;
  /** Holds the first and last key to the ends of the animation. */
  readonly whole: boolean;
  readonly ease: Ease;
}

/** Turns changes at some moments into a layer that lies over `layers`. */
export function poseLayer(rig: Rig, motion: Motion, layers: readonly Layer[], keys: readonly PoseKey[], { name, fade, whole, ease }: LayerOptions): Layer {
  const body = new Humanoid(rig);
  const last = motion.frames - 1;
  const rot = new Map<number, Key[]>();
  const pos = new Map<number, Key[]>();
  const put = (to: Map<number, Key[]>, bone: number, frame: number, value: number[]) => { if (!to.has(bone)) to.set(bone, []); to.get(bone)!.push({ frame, value, ease }); };
  for (const { frame, parts } of [...keys].sort((a, b) => a.frame - b.frame)) {
    if (frame > last) throw new Error(`There is no frame ${frame}. The last one is ${last}.`);
    const was = applyLayers(layers, frame, sampleMotion({ ...motion, loop: false }, frame, new Pose(rig)));
    const now = changePose(body, new Pose(rig).copy(was), parts);
    for (let b = 0; b < rig.size; b++) {
      const turn = new Quaternion().fromArray(was.rot, b * 4).invert().multiply(new Quaternion().fromArray(now.rot, b * 4)).normalize();
      if (Math.abs(turn.w) < 1 - 1e-8) put(rot, b, frame, turn.toArray());
      const by = [0, 1, 2].map((k) => now.pos[b * 3 + k]! - was.pos[b * 3 + k]!);
      if (by.some((v) => Math.abs(v) > 1e-6)) put(pos, b, frame, by);
    }
  }
  if (!rot.size && !pos.size) throw new Error("Nothing changes with this. Give at least one part an angle or a move.");
  // "0 degrees on this frame" is a key too: the part is there as it was, and the change begins or ends there.
  const limbOf = (part: string): number[] => {
    const side = part.at(-1) as Side;
    const limbs = part === "hips" ? [body.leg("l"), body.leg("r")] : part.startsWith("hand_") ? [body.arm(side)] : part.startsWith("foot_") ? [body.leg(side)] : [];
    const fingers = part.startsWith("hand_") ? handShape(rig, side, "open").map(([bone]) => bone) : [];
    return [...(part === "back" ? body.spine : [body.find(partOf(part))]), ...fingers, ...limbs.flatMap((l) => [l.upper, l.lower, l.end])];
  };
  for (const { frame, parts } of keys) for (const bone of new Set(Object.keys(parts).flatMap(limbOf))) {
    for (const [to, none] of [[rot, [0, 0, 0, 1]], [pos, [0, 0, 0]]] as const) {
      const list = to.get(bone);
      if (list && !list.some((k) => k.frame === frame)) { list.push({ frame, value: [...none], ease }); list.sort((a, b) => a.frame - b.frame); }
    }
  }
  // Many animations move the fingers too. A shape stays the shape, so it gets more keys where they do.
  const under = new Map<number, Pose>();
  const at = (frame: number): Pose => under.get(frame) ?? under.set(frame, applyLayers(layers, frame, sampleMotion({ ...motion, loop: false }, frame, new Pose(rig)))).get(frame)!;
  for (const side of ["l", "r"] as const) {
    const shaped = keys.flatMap(({ frame, parts }) => { const set = parts[`hand_${side}`]; return set ? [{ frame, shape: set.fingers && handShape(rig, side, set.fingers) }] : []; }).sort((a, b) => a.frame - b.frame);
    const [first, end] = [shaped[0], shaped.at(-1)];
    if (whole && first && end) { shaped.unshift({ ...first, frame: 0 }); shaped.push({ ...end, frame: last }); }
    for (const [i, a] of shaped.entries()) {
      const b = shaped[i + 1];
      if (!b?.shape || !a.shape || b.frame <= a.frame) continue;
      const joints = a.shape.map(([bone, from], j) => {
        const way: Key[] = [{ frame: a.frame, value: from.toArray(), ease }, { frame: b.frame, value: b.shape![j]![1].toArray(), ease }];
        const turns = Array.from({ length: b.frame - a.frame + 1 }, (_, i) => new Quaternion().fromArray(at(a.frame + i).rot, bone * 4).invert().multiply(new Quaternion().fromArray(valueAt(way, a.frame + i))).normalize());
        return { bone, turns };
      });
      const cuts = new Set([0, b.frame - a.frame]);
      const look = (from: number, to: number): void => {
        let [worst, where] = [4 * RAD, -1];
        for (const { turns } of joints) for (let i = from + 1; i < to; i++) {
          const off = turns[from]!.clone().slerp(turns[to]!, (i - from) / (to - from)).angleTo(turns[i]!);
          if (off > worst) [worst, where] = [off, i];
        }
        if (where < 0) return;
        cuts.add(where);
        look(from, where);
        look(where, to);
      };
      look(0, b.frame - a.frame);
      const more = [...cuts].map((i) => ({ i, frame: a.frame + i }));
      for (const { bone, turns } of joints) {
        const old = (rot.get(bone) ?? []).filter((k) => !more.some((m) => m.frame === k.frame));
        rot.set(bone, [...old, ...more.map(({ i, frame }): Key => ({ frame, value: turns[i]!.toArray(), ease: "linear" }))].sort((x, y) => x.frame - y.frame));
      }
    }
  }
  for (const [to, none] of [[rot, [0, 0, 0, 1]], [pos, [0, 0, 0]]] as const) for (const list of to.values()) {
    if (whole) continue;
    const [first, end] = [list[0]!.frame, list.at(-1)!.frame];
    if (first > 0) list.unshift({ frame: Math.max(0, Math.min(first - 1, first - fade)), value: [...none], ease });
    if (end < last) list.push({ frame: Math.min(last, Math.max(end + 1, end + fade)), value: [...none], ease });
  }
  return { ...newLayer(name), rot, pos };
}
