import { Quaternion, Vector3 } from "three";
import { standing } from "../core/blend";
import { Humanoid } from "../core/humanoid";
import { solveLimb } from "../core/ik";
import { type Motion, sampleMotion, withFrames, writeFrame } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";

/* Ways of reshaping a finished animation. Each takes a motion and returns a new one. */

const UP = new Vector3(0, 1, 0);
const RAD = Math.PI / 180;
const SIDES = ["l", "r"] as const;
const frameOf = (m: Motion, f: number, pose: Pose) => sampleMotion({ ...m, loop: false }, f, pose);

export interface Timing {
  readonly from: number;
  readonly to: number;
  /** 2 plays twice as fast. */
  readonly speed: number;
  readonly reverse: boolean;
}
/** Cuts, speeds up, slows down or turns round an animation. */
export function retime(rig: Rig, motion: Motion, { from, to, speed, reverse }: Timing): Motion {
  const last = motion.frames - 1;
  const [a, b] = [Math.max(0, Math.min(from, to)), Math.min(last, Math.max(from, to))];
  const steps = Math.max(1, Math.round((b - a) / speed));
  const poses = Array.from({ length: steps + 1 }, (_, f) => {
    const t = (reverse ? steps - f : f) / steps;
    return frameOf(motion, a + (b - a) * t, new Pose(rig));
  });
  return withFrames(motion, poses, { loop: motion.loop && a === 0 && b === last });
}

/**
 * Changes the speed from one frame to another and holds the last of them still, while everything
 * before and after stays as it is. The speed changes over a few frames, as a body's does.
 */
export function retimePart(rig: Rig, motion: Motion, { from, to, speed, hold }: { readonly from: number; readonly to: number; readonly speed: number; readonly hold: number }): Motion {
  const last = motion.frames - 1;
  const [a, b] = [Math.max(0, Math.min(from, to)), Math.min(last, Math.max(from, to))];
  const steps = b > a ? Math.max(1, Math.round((b - a) / speed)) : 0;
  const at = [
    ...Array.from({ length: a }, (_, f) => f),
    ...Array.from({ length: steps }, (_, n) => a + ((b - a) * n) / steps),
    ...Array.from({ length: Math.round(hold * motion.fps) }, () => b),
    ...Array.from({ length: last - b + 1 }, (_, n) => b + n),
  ];
  const end = at.length - 1;
  const read = (n: number): number => (n < 0 ? 2 * at[0]! - read(Math.min(-n, end)) : n > end ? 2 * at[end]! - read(Math.max(2 * end - n, 0)) : at[n]!);
  const poses = at.map((_, n) => {
    const t = end < 4 ? at[n]! : (read(n - 2) + read(n - 1) + read(n) + read(n + 1) + read(n + 2)) / 5;
    return frameOf(motion, Math.min(Math.max(t, 0), last), new Pose(rig));
  });
  return withFrames(motion, poses);
}

export type Part = "arms" | "back" | "head" | "legs";
const partsOf = (body: Humanoid): Record<Part, number[]> => {
  const both = (...names: string[]) => SIDES.flatMap((s) => names.map((n) => body.find(`${n}_${s}`))).filter((b) => b >= 0);
  return {
    arms: both("clavicle", "upperarm", "lowerarm", "hand"),
    back: [...body.spine],
    head: [body.find("neck"), body.find("head")].filter((b) => b >= 0),
    legs: both("thigh", "calf", "foot"),
  };
};
const lowest = (body: Humanoid, pose: Pose) => Math.min(...SIDES.map((s) => {
  const toe = body.find(`toe_${s}`);
  return pose.getWorldPos(toe >= 0 ? toe : body.need(`foot_${s}`)).y;
}));
const top = (body: Humanoid) => (body.find("root") >= 0 ? body.find("root") : body.need("pelvis"));
const shiftHips = (body: Humanoid, pose: Pose, by: Vector3) => pose.setWorldPos(body.need("pelvis"), pose.getWorldPos(body.need("pelvis")).add(by));

/** Makes each part of the body move more (above 1) or less (below 1) about its average pose. */
export function exaggerate(rig: Rig, motion: Motion, amounts: Readonly<Record<Part, number>>): Motion {
  const body = new Humanoid(rig);
  const parts = partsOf(body);
  const out: Motion = { ...motion, pos: motion.pos.slice(), rot: motion.rot.slice(), ...(motion.face && { face: motion.face.slice() }) };
  const q = new Quaternion();
  for (const part of Object.keys(parts) as Part[]) {
    if (amounts[part] === 1) continue;
    for (const b of parts[part]) {
      const sum = [0, 0, 0, 0];
      const at = (f: number) => (f * motion.bones + b) * 4;
      for (let f = 0; f < motion.frames; f++) {
        let dot = 0;
        for (let k = 0; k < 4; k++) dot += motion.rot[at(0) + k]! * motion.rot[at(f) + k]!;
        for (let k = 0; k < 4; k++) sum[k]! += (dot < 0 ? -1 : 1) * motion.rot[at(f) + k]!;
      }
      const middle = new Quaternion().fromArray(sum).normalize();
      const back = middle.clone().invert();
      for (let f = 0; f < motion.frames; f++) {
        const away = back.clone().multiply(q.fromArray(motion.rot, at(f)));
        if (away.w < 0) away.set(-away.x, -away.y, -away.z, -away.w);
        const half = Math.acos(Math.min(1, away.w));
        const s = Math.sin(half);
        if (s > 1e-6) {
          const k = Math.sin(Math.min(half * amounts[part], 1.5)) / s;
          away.set(away.x * k, away.y * k, away.z * k, Math.cos(Math.min(half * amounts[part], 1.5)));
        }
        middle.clone().multiply(away).normalize().toArray(out.rot, at(f));
      }
    }
  }
  if (amounts.legs === 1) return out;
  // Longer steps would lift or sink the feet, so the hips take up the difference.
  const [was, now] = [new Pose(rig), new Pose(rig)];
  for (let f = 0; f < motion.frames; f++) {
    frameOf(motion, f, was);
    frameOf(out, f, now);
    writeFrame(out, f, shiftHips(body, now, new Vector3(0, lowest(body, was) - lowest(body, now), 0)));
  }
  return out;
}

export interface Posture {
  /** Degrees forward from the hips up. */
  readonly lean: number;
  readonly head: number;
  /** Degrees the arms are held away from the body. */
  readonly arms: number;
  /** Centimetres. */
  readonly crouch: number;
  readonly feet: number;
}
export const UPRIGHT: Posture = { lean: 0, head: 0, arms: 0, crouch: 0, feet: 0 };

/** Holds the body differently all the way through, without changing what it does. */
export function posture(rig: Rig, motion: Motion, set: Posture): Motion {
  const body = new Humanoid(rig);
  const poses = Array.from({ length: motion.frames }, (_, f) => {
    const pose = frameOf(motion, f, new Pose(rig));
    const { yaw } = standing(body, pose);
    const left = new Vector3(1, 0, 0).applyAxisAngle(UP, yaw);
    const ahead = new Vector3(0, 0, 1).applyAxisAngle(UP, yaw);
    const turn = (bone: number, axis: Vector3, degrees: number) => {
      if (bone >= 0 && degrees) pose.setWorldRot(bone, pose.getWorldRot(bone).premultiply(new Quaternion().setFromAxisAngle(axis, degrees * RAD)));
    };
    const legs = SIDES.map((s) => {
      const limb = body.leg(s);
      return { limb, to: pose.getWorldPos(limb.end).addScaledVector(left, (s === "l" ? 1 : -1) * (set.feet / 200)) };
    });
    if (set.crouch) shiftHips(body, pose, new Vector3(0, -set.crouch / 100, 0));
    if (set.crouch || set.feet) for (const { limb, to } of legs) solveLimb(pose, limb, to);
    for (const b of body.spine) turn(b, left, set.lean / body.spine.length);
    // The head keeps looking where it did, then takes its own tilt.
    turn(body.find("neck"), left, -set.lean * 0.4 + set.head * 0.4);
    turn(body.find("head"), left, -set.lean * 0.4 + set.head * 0.6);
    for (const s of SIDES) turn(body.need(`upperarm_${s}`), ahead, (s === "l" ? 1 : -1) * set.arms);
    return pose;
  });
  return withFrames(motion, poses);
}

export interface Look {
  readonly name: string;
  readonly speed: number;
  readonly amounts: Readonly<Record<Part, number>>;
  readonly posture: Posture;
}
/** Ways of moving, made only of the settings above, so each can be taken further by hand. */
export const LOOKS: Readonly<Record<string, Look>> = {
  tired: { name: "Tired", speed: 0.78, amounts: { arms: 0.7, back: 1.2, head: 1.2, legs: 0.85 }, posture: { lean: 16, head: 22, arms: -4, crouch: 3, feet: 2 } },
  proud: { name: "Proud", speed: 0.94, amounts: { arms: 1.15, back: 1, head: 0.6, legs: 1.05 }, posture: { lean: -8, head: -6, arms: 7, crouch: 0, feet: 0 } },
  sneaky: { name: "Sneaky", speed: 0.62, amounts: { arms: 0.55, back: 0.8, head: 1, legs: 0.95 }, posture: { lean: 26, head: -8, arms: 14, crouch: 16, feet: 6 } },
  heavy: { name: "Heavy", speed: 0.82, amounts: { arms: 1.1, back: 1.6, head: 1, legs: 0.95 }, posture: { lean: 5, head: 0, arms: 15, crouch: 5, feet: 16 } },
  lively: { name: "Lively", speed: 1.14, amounts: { arms: 1.45, back: 1.35, head: 1.2, legs: 1.12 }, posture: { lean: 0, head: -5, arms: 3, crouch: 0, feet: 0 } },
  stiff: { name: "Stiff", speed: 0.95, amounts: { arms: 0.25, back: 0.2, head: 0.1, legs: 0.85 }, posture: { lean: -3, head: 0, arms: 2, crouch: 0, feet: 0 } },
};

export const DIRECTIONS = [
  [0, "forward"], [45, "forward left"], [90, "left"], [135, "back left"], [180, "back"], [-135, "back right"], [-90, "right"], [-45, "forward right"],
] as const;

/**
 * Turns a forward walk or run to go another way while the chest keeps facing ahead. Positive is to
 * his left. The steps turn all the way, the hips part of it, and the back takes the rest out again.
 * Going backward is the forward step played in reverse.
 */
export function steer(rig: Rig, motion: Motion, degrees: number): Motion {
  if (degrees === 0) return motion;
  const back = Math.abs(degrees) > 90;
  const angle = (back ? degrees - Math.sign(degrees) * 180 : degrees) * RAD;
  const body = new Humanoid(rig);
  const last = motion.frames - 1;
  const source = back ? retime(rig, motion, { from: 0, to: last, speed: 1, reverse: true }) : motion;
  const poses = Array.from({ length: source.frames }, (_, f) => frameOf(source, f, new Pose(rig)));
  const hip = body.need("pelvis");
  const [start, end] = [poses[0]!, poses.at(-1)!].map((p) => p.getWorldPos(hip).setY(0)) as [Vector3, Vector3];
  const path = (f: number) => start.clone().lerp(end, last ? f / last : 0);
  // The foot rolls over its toes, so the toes are what stays put and the ankle follows from them.
  const legs = SIDES.map((s) => ({ limb: body.leg(s), toe: body.find(`toe_${s}`) >= 0 ? body.find(`toe_${s}`) : body.need(`foot_${s}`) }));
  const middles = legs.map(({ toe }) => {
    const sum = new Vector3();
    // The last frame of a loop is the first again, so it is left out of the average.
    const count = Math.max(1, last);
    for (let f = 0; f < count; f++) sum.add(poses[f]!.getWorldPos(toe).setY(0).sub(path(f)));
    return sum.divideScalar(count);
  });
  const hips = angle * 0.42;
  const root = top(body);
  poses.forEach((pose, f) => {
    const p = path(f);
    const to = start.clone().add(p.clone().sub(start).applyAxisAngle(UP, angle));
    const feet = legs.map(({ limb, toe }, i) => {
      const now = pose.getWorldPos(toe);
      const ankle = pose.getWorldPos(limb.end).sub(now).applyAxisAngle(UP, hips);
      const step = now.clone().setY(0).sub(p).sub(middles[i]!);
      return to.clone().add(middles[i]!.clone().applyAxisAngle(UP, hips)).add(step.applyAxisAngle(UP, angle)).setY(now.y).add(ankle);
    });
    const at = to.clone().add(pose.getWorldPos(hip).sub(p).applyAxisAngle(UP, hips));
    if (root !== hip) pose.setWorldPos(root, pose.getWorldPos(root).sub(p).add(to));
    pose.setWorldRot(hip, pose.getWorldRot(hip).premultiply(new Quaternion().setFromAxisAngle(UP, hips)));
    pose.setWorldPos(hip, at);
    legs.forEach(({ limb }, i) => solveLimb(pose, limb, feet[i]!));
    const undo = new Quaternion().setFromAxisAngle(UP, -hips / Math.max(1, body.spine.length));
    for (const b of body.spine) pose.setWorldRot(b, pose.getWorldRot(b).premultiply(undo));
  });
  return withFrames(motion, poses);
}
