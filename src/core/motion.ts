import {
  AnimationClip,
  type KeyframeTrack,
  Quaternion,
  NumberKeyframeTrack,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { FACE } from "./face";
import type { Pose } from "./pose";
import type { Rig, RigSource } from "./rig";
import type { Face } from "./shapes";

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
  /** The strengths of the face shapes on each frame. Missing when the face does nothing. */
  readonly face?: Float32Array | undefined;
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
  const faces = poses.some((p) => p.face.some((v) => v !== 0));
  const face = faces ? new Float32Array(poses.length * FACE.length) : undefined;
  if (face) poses.forEach((p, f) => face.set(p.face, f * FACE.length));
  return { ...like, ...changes, frames: poses.length, pos, rot, face };
}

export function writeFrame(motion: Motion, frame: number, pose: Pose): void {
  motion.pos.set(pose.pos, frame * motion.bones * 3);
  motion.rot.set(pose.rot, frame * motion.bones * 4);
  if (motion.face) motion.face.set(pose.face, frame * FACE.length);
  else if (pose.face.some((v) => v !== 0)) {
    // Only animations in which the face does something carry it.
    const face = new Float32Array(motion.frames * FACE.length);
    face.set(pose.face, frame * FACE.length);
    (motion as { face?: Float32Array }).face = face;
  }
}

/** The frames from one to another, both included. A part of a loop is no loop any more. */
export function cut(motion: Motion, first: number, last: number): Motion {
  const from = Math.max(0, Math.min(first, last, motion.frames - 1));
  const to = Math.min(motion.frames - 1, Math.max(first, last));
  if (from === 0 && to === motion.frames - 1) return motion;
  const { bones } = motion;
  return { ...motion, loop: false, frames: to - from + 1, pos: motion.pos.slice(from * bones * 3, (to + 1) * bones * 3), rot: motion.rot.slice(from * bones * 4, (to + 1) * bones * 4), ...(motion.face && { face: motion.face.slice(from * FACE.length, (to + 1) * FACE.length) }) };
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
  const { face } = motion;
  if (face) for (let k = 0; k < FACE.length; k++) pose.face[k] = face[a * FACE.length + k]! * (1 - t) + face[b * FACE.length + k]! * t;
  else pose.face.fill(0);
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
    const shape = /^morphTargetInfluences(?:\[(\d+)\])?$/.exec(kind);
    if (shape && source.face) { readFaceTrack(track, track.name.slice(0, dot), shape[1] === undefined ? null : Number(shape[1]), source.face, motion, clip.duration); continue; }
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

/** Reads what a clip does with the shapes of a mesh, one of them or all. */
function readFaceTrack(track: KeyframeTrack, mesh: string, one: number | null, face: Face, motion: Motion, seconds: number): void {
  const curve = (track as KeyframeTrack & { createInterpolant(): { evaluate(t: number): ArrayLike<number> } }).createInterpolant();
  const seen = new Float32Array(motion.frames * FACE.length);
  let known = false;
  for (let f = 0; f < motion.frames; f++) {
    const values = curve.evaluate(Math.min(f / motion.fps, seconds));
    for (let i = 0; i < values.length; i++) known = face.read(mesh, one ?? i, values[i]!, seen, f * FACE.length) || known;
  }
  if (!known || seen.every((v) => v < 1e-4)) return;
  const all = motion.face ?? new Float32Array(seen.length);
  seen.forEach((v, i) => { all[i] = Math.max(all[i]!, v); });
  (motion as { face?: Float32Array }).face = all;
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
  const { face } = source;
  const shown = motion.face && face ? Array.from({ length: frames }, (_, f) => motion.face!.subarray(f * FACE.length, (f + 1) * FACE.length)) : null;
  const turned = new Set(shown ? face!.turnedBones() : []);
  for (let i = 0; i < bones; i++) {
    const { name, restPos } = source.rig.bones[i]!;
    const turns = new Float32Array(frames * 4);
    const places = new Float32Array(frames * 3);
    let travels = false;
    for (let f = 0; f < frames; f++) {
      const at = f * bones + i;
      q.fromArray(motion.rot, at * 4);
      if (turned.has(i)) for (const [bone, turn] of face!.turns(shown![f]!)) if (bone === i) q.premultiply(turn);
      source.toFileRot(i, q).toArray(turns, f * 4);
      v.fromArray(motion.pos, at * 3);
      travels ||= Math.hypot(v.x - restPos[0], v.y - restPos[1], v.z - restPos[2]) > 1e-5;
      source.toFilePos(i, v).toArray(places, f * 3);
    }
    tracks.push(new QuaternionKeyframeTrack(`${name}.quaternion`, times, turns));
    if (travels) tracks.push(new VectorKeyframeTrack(`${name}.position`, times, places));
  }
  if (shown) for (const { mesh } of face!.drives) {
    const wide = mesh.morphTargetInfluences!.length;
    const was = mesh.morphTargetInfluences!.slice();
    const values = new Float32Array(frames * wide);
    shown.forEach((strengths, f) => { face!.show(strengths); values.set(mesh.morphTargetInfluences!, f * wide); });
    was.forEach((v, k) => { mesh.morphTargetInfluences![k] = v; });
    tracks.push(new NumberKeyframeTrack(`${mesh.name}.morphTargetInfluences`, times, values));
  }
  return new AnimationClip(motion.name, secondsOf(motion), tracks);
}
