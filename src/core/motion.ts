import {
  AnimationClip,
  type KeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import type { Pose } from "./pose";
import type { Rig, RigSource } from "./rig";

/**
 * An animation as every tool sees it: each bone's local place and turn on each frame.
 * A looping motion ends on a copy of its first frame, so its length is `frames - 1` steps.
 */
export interface Motion {
  readonly name: string;
  readonly fps: number;
  readonly frames: number;
  readonly loop: boolean;
  readonly bones: number;
  readonly pos: Float32Array;
  readonly rot: Float32Array;
}

export function restMotion(rig: Rig, name: string, frames: number, fps = 30, loop = false): Motion {
  if (!Number.isInteger(frames) || frames < 1) throw new Error("A motion needs at least 1 frame.");
  const pos = new Float32Array(frames * rig.size * 3);
  const rot = new Float32Array(frames * rig.size * 4);
  for (let f = 0; f < frames; f++)
    rig.bones.forEach((b, i) => {
      pos.set(b.restPos, (f * rig.size + i) * 3);
      rot.set(b.restRot, (f * rig.size + i) * 4);
    });
  return { name, fps, frames, loop, bones: rig.size, pos, rot };
}

export function withFrames(like: Motion, poses: readonly Pose[], changes: Partial<Motion> = {}): Motion {
  const { bones } = like;
  const pos = new Float32Array(poses.length * bones * 3);
  const rot = new Float32Array(poses.length * bones * 4);
  poses.forEach((p, f) => {
    pos.set(p.pos, f * bones * 3);
    rot.set(p.rot, f * bones * 4);
  });
  return { ...like, ...changes, frames: poses.length, pos, rot };
}

export function writeFrame(motion: Motion, frame: number, pose: Pose): void {
  motion.pos.set(pose.pos, frame * motion.bones * 3);
  motion.rot.set(pose.rot, frame * motion.bones * 4);
}

export const secondsOf = (m: Motion): number => (m.frames - 1) / m.fps;

/** Fills `pose` with the motion at a frame, which may fall between two. Past the ends it loops or holds. */
export function sampleMotion(motion: Motion, frame: number, pose: Pose): Pose {
  const { bones, pos, rot } = motion;
  const last = motion.frames - 1;
  let at = frame;
  if (last === 0) at = 0;
  else if (motion.loop) at = ((frame % last) + last) % last;
  else at = Math.min(Math.max(frame, 0), last);
  const a = Math.floor(at);
  const b = Math.min(a + 1, last);
  const t = at - a;
  for (let i = 0; i < bones; i++) {
    const pa = (a * bones + i) * 3;
    const pb = (b * bones + i) * 3;
    for (let k = 0; k < 3; k++) pose.pos[i * 3 + k] = pos[pa + k]! * (1 - t) + pos[pb + k]! * t;
    Quaternion.slerpFlat(
      pose.rot as unknown as number[], i * 4,
      rot as unknown as number[], (a * bones + i) * 4,
      rot as unknown as number[], (b * bones + i) * 4,
      t,
    );
  }
  return pose.update();
}

/** Reads a loaded clip onto a rig. Bones the clip leaves out stay at rest, or as they are in `held`. */
export function motionFromClip(clip: AnimationClip, source: RigSource, fps = 30, loop = false, held?: Pose): Motion {
  const { rig } = source;
  const frames = Math.max(1, Math.round(clip.duration * fps) + 1);
  const motion = restMotion(rig, clip.name, frames, fps, loop);
  if (held) for (let f = 0; f < frames; f++) writeFrame(motion, f, held);
  const v = new Vector3();
  const q = new Quaternion();
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf(".");
    const bone = rig.find(track.name.slice(0, dot).split("/").pop()!);
    const kind = track.name.slice(dot + 1);
    if (bone < 0 || (kind !== "position" && kind !== "quaternion")) continue;
    const curve = (track as KeyframeTrack & { createInterpolant(): { evaluate(t: number): ArrayLike<number> } })
      .createInterpolant();
    for (let f = 0; f < frames; f++) {
      const value = curve.evaluate(Math.min(f / fps, clip.duration)) as number[];
      const at = f * rig.size + bone;
      if (kind === "position") source.toRigPos(bone, v.fromArray(value)).toArray(motion.pos, at * 3);
      else source.toRigRot(bone, q.fromArray(value)).toArray(motion.rot, at * 4);
    }
  }
  return motion;
}

/** Names of movements that are made to repeat. */
const REPEATS = /loop|cycle|idle|walk|run|jog|sprint|stride|strafe|sneak|crawl|swim|fly|float|hover|danc|breath|aiming|blocking|cheer|talk|tread|gallop|trot|canter/i;
/**
 * Whether an animation from a file is a loop, which files do not say. Its end has to meet its start.
 * That alone is not enough: a hit or a reload often ends as it began too, so its name has to say it.
 */
export function repeats(motion: Motion): boolean {
  const { bones, frames, pos, rot } = motion;
  const last = (frames - 1) * bones;
  if (frames < 6 || !REPEATS.test(motion.name)) return false;
  let tall = 0;
  for (let b = 0; b < bones; b++) tall = Math.max(tall, Math.abs(pos[b * 3 + 1]!));
  for (let b = 0; b < bones; b++) {
    if (new Quaternion().fromArray(rot, b * 4).angleTo(new Quaternion().fromArray(rot, (last + b) * 4)) > 0.052) return false;
    // Only the height counts, since a walk ends somewhere else than it began.
    if (Math.abs(pos[b * 3 + 1]! - pos[(last + b) * 3 + 1]!) > tall * 0.02) return false;
  }
  return true;
}

/** Makes a clip for the loaded model. Only bones that move from their rest place get place keys. */
export function clipFromMotion(motion: Motion, source: RigSource): AnimationClip {
  const { frames, bones, fps } = motion;
  const times = Float32Array.from({ length: frames }, (_, f) => f / fps);
  const tracks: KeyframeTrack[] = [];
  const v = new Vector3();
  const q = new Quaternion();
  for (let i = 0; i < bones; i++) {
    const { name, restPos } = source.rig.bones[i]!;
    const turns = new Float32Array(frames * 4);
    const places = new Float32Array(frames * 3);
    let travels = false;
    for (let f = 0; f < frames; f++) {
      const at = f * bones + i;
      source.toFileRot(i, q.fromArray(motion.rot, at * 4)).toArray(turns, f * 4);
      v.fromArray(motion.pos, at * 3);
      travels ||= Math.hypot(v.x - restPos[0], v.y - restPos[1], v.z - restPos[2]) > 1e-5;
      source.toFilePos(i, v).toArray(places, f * 3);
    }
    tracks.push(new QuaternionKeyframeTrack(`${name}.quaternion`, times, turns));
    if (travels) tracks.push(new VectorKeyframeTrack(`${name}.position`, times, places));
  }
  return new AnimationClip(motion.name, secondsOf(motion), tracks);
}
