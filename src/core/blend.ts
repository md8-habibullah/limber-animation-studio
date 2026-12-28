import { Quaternion, Vector3 } from "three";
import { Humanoid } from "./humanoid";
import { type Motion, sampleMotion, withFrames } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

const UP = new Vector3(0, 1, 0);

/** Where a body stands on the floor and which way it faces, as a turn about the vertical. */
export function standing(body: Humanoid, pose: Pose): { place: Vector3; yaw: number } {
  const place = pose.getWorldPos(body.need("pelvis")).setY(0);
  const left = pose.getWorldPos(body.need("thigh_l")).sub(pose.getWorldPos(body.need("thigh_r")));
  return { place, yaw: Math.atan2(-left.z, left.x) };
}

/** Turns and slides a whole pose over the floor, about `about`. */
export function moveBody(body: Humanoid, pose: Pose, about: Vector3, yaw: number, to: Vector3): Pose {
  const top = body.find("root") >= 0 ? body.find("root") : body.need("pelvis");
  const turn = new Quaternion().setFromAxisAngle(UP, yaw);
  const place = pose.getWorldPos(top).sub(about).applyQuaternion(turn).add(to);
  pose.setWorldRot(top, pose.getWorldRot(top).premultiply(turn));
  return pose.setWorldPos(top, place);
}

/** The whole motion moved over the floor so that on `frame` he stands at `place`, facing `yaw`. */
export function placeMotion(rig: Rig, motion: Motion, frame: number, place: Vector3, yaw: number): Motion {
  const body = new Humanoid(rig);
  const pose = new Pose(rig);
  const now = standing(body, sampleMotion({ ...motion, loop: false }, frame, pose));
  return withFrames(motion, Array.from({ length: motion.frames }, (_, f) =>
    moveBody(body, sampleMotion({ ...motion, loop: false }, f, new Pose(rig)), now.place, yaw - now.yaw, place)));
}

export function mixPoses(a: Pose, b: Pose, t: number, out: Pose): Pose {
  for (let i = 0; i < out.pos.length; i++) out.pos[i] = a.pos[i]! * (1 - t) + b.pos[i]! * t;
  const [ra, rb, ro] = [a.rot, b.rot, out.rot] as unknown as [number[], number[], number[]];
  for (let i = 0; i < ro.length; i += 4) Quaternion.slerpFlat(ro, i, ra, i, rb, i, t);
  for (let i = 0; i < out.face.length; i++) out.face[i] = a.face[i]! * (1 - t) + b.face[i]! * t;
  return out.update();
}

/**
 * Plays `next` after `first`, starting it where and facing the way `first` leaves off, and blending
 * over the last `overlap` frames of `first`.
 */
export function playAfter(rig: Rig, first: Motion, next: Motion, overlap: number): Motion {
  if (first.fps !== next.fps) throw new Error("Both animations need the same frame rate.");
  const body = new Humanoid(rig);
  const over = Math.max(0, Math.min(Math.floor(overlap), first.frames - 1, next.frames - 1));
  const a = new Pose(rig);
  const b = new Pose(rig);
  const end = standing(body, sampleMotion({ ...first, loop: false }, first.frames - 1, a));
  const begin = standing(body, sampleMotion({ ...next, loop: false }, 0, b));
  const total = first.frames + next.frames - 1 - over;
  const poses = Array.from({ length: total }, (_, f) => {
    const out = new Pose(rig);
    const g = f - (first.frames - 1 - over);
    if (g < 0) return sampleMotion({ ...first, loop: false }, f, out);
    sampleMotion({ ...next, loop: false }, g, b);
    moveBody(body, b, begin.place, end.yaw - begin.yaw, end.place);
    if (g >= over) return out.copy(b);
    const t = g / over;
    return mixPoses(sampleMotion({ ...first, loop: false }, f, a), b, t * t * (3 - 2 * t), out);
  });
  return withFrames(first, poses, { loop: false });
}
