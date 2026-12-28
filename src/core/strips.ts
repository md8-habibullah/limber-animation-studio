import { mixPoses, moveBody, standing } from "./blend";
import { Humanoid } from "./humanoid";
import { type Motion, restMotion, sampleMotion, writeFrame } from "./motion";
import { putPart } from "./part";
import { Pose } from "./pose";
import type { Rig } from "./rig";
import { Vector3 } from "three";

/*
 * Animations laid out in time, as pieces of film on a table. The main row plays them one after another:
 * where two lie over each other they blend, and where there is a gap the last pose is held. A strip on
 * the upper row changes only some joints of what plays under it.
 */

export interface Strip {
  readonly id: string;
  readonly name: string;
  /** The whole animation it is cut from, on the skeleton of the character on the stage. */
  readonly motion: Motion;
  /** The frame of the stage it begins on. */
  readonly at: number;
  /** The first and last of its own frames that play. */
  readonly from: number;
  readonly to: number;
  /** 2 is twice as fast. */
  readonly speed: number;
  /** How often it plays. */
  readonly times: number;
  /** Lies on the upper row and changes only these joints. */
  readonly joints: readonly number[] | null;
  /** Upper row: frames it takes to come in and to go. */
  readonly fade: number;
}

export const stripOf = (motion: Motion, at = 0, more: Partial<Strip> = {}): Strip =>
  ({ id: crypto.randomUUID(), name: motion.name, motion, at, from: 0, to: motion.frames - 1, speed: 1, times: 1, joints: null, fade: 6, ...more });

/** Steps from its first frame on the stage to its last, once through. */
const onceOf = (s: Strip, fps: number): number => Math.max(s.to - s.from, 0) * (fps / s.motion.fps) / s.speed;
/** The last frame of the stage it plays on. */
export const endOf = (s: Strip, fps: number): number => s.at + Math.max(Math.round(onceOf(s, fps) * s.times), s.to > s.from ? 1 : 0);
export const isWhole = (s: Strip): boolean => s.at === 0 && s.from === 0 && s.to === s.motion.frames - 1 && s.speed === 1 && s.times === 1 && !s.joints;

/** Where a strip has to be moved so that each time it plays goes on from where the time before ended. */
interface Placed { readonly strip: Strip; readonly end: number; readonly moves: readonly { from: Vector3; yaw: number; to: Vector3 }[] }

/** One animation of everything on the table, on this many frames a second. */
export function arrange(rig: Rig, strips: readonly Strip[], name: string, fps: number): Motion {
  const rows = strips.filter((s) => s.to >= s.from);
  const main = rows.filter((s) => !s.joints).sort((a, b) => a.at - b.at);
  const upper = rows.filter((s) => s.joints);
  if (main.length === 1 && isWhole(main[0]!) && !upper.length && main[0]!.motion.fps === fps) return { ...main[0]!.motion, name };
  const last = Math.max(1, ...(main.length ? main : upper).map((s) => endOf(s, fps)));
  const out = restMotion(rig, name, last + 1, fps, main.length === 1 && main[0]!.motion.loop && main[0]!.from === 0 && main[0]!.to === main[0]!.motion.frames - 1 && main[0]!.at === 0);
  const body = new Humanoid(rig);
  const walks = body.find("pelvis") >= 0 && body.find("thigh_l") >= 0;

  const read = (s: Strip, moves: Placed["moves"], step: number, pose: Pose): Pose => {
    const once = onceOf(s, fps);
    const n = once ? Math.min(s.times - 1, Math.floor(step / once + 1e-6)) : 0;
    const own = Math.min(s.from + Math.max(step - n * once, 0) * s.speed * (s.motion.fps / fps), s.to);
    sampleMotion({ ...s.motion, loop: false }, own, pose);
    const move = moves[n];
    return move && walks ? moveBody(body, pose, move.from, move.yaw, move.to) : pose;
  };
  const placed: Placed[] = [];
  let before: { place: Vector3; yaw: number } | null = null;
  for (const strip of main) {
    const moves: { from: Vector3; yaw: number; to: Vector3 }[] = [];
    if (walks) {
      const first = standing(body, sampleMotion({ ...strip.motion, loop: false }, strip.from, new Pose(rig)));
      const final = standing(body, sampleMotion({ ...strip.motion, loop: false }, strip.to, new Pose(rig)));
      for (let n = 0; n < strip.times; n++) {
        const at: { place: Vector3; yaw: number } = before ?? first;
        const yaw = at.yaw - first.yaw;
        moves.push({ from: first.place, yaw, to: at.place });
        before = { place: final.place.clone().sub(first.place).applyAxisAngle(new Vector3(0, 1, 0), yaw).add(at.place), yaw: final.yaw + yaw };
      }
    }
    placed.push({ strip, end: endOf(strip, fps), moves });
  }

  const [now, next] = [new Pose(rig), new Pose(rig)];
  for (let f = 0; f <= last; f++) {
    now.reset();
    let has = false;
    for (const [i, p] of placed.entries()) {
      if (f < p.strip.at && has) break;
      // Before the first strip its first pose is held, and in a gap the last one of the strip before.
      const step = Math.min(Math.max(f, p.strip.at), p.end) - p.strip.at;
      if (f < p.strip.at && i > 0) break;
      if (!has) { read(p.strip, p.moves, step, now); has = true; continue; }
      const over = placed.slice(0, i).reduce((end, q) => Math.max(end, q.end), 0) - p.strip.at;
      if (over <= 0 || f >= p.strip.at + over) { read(p.strip, p.moves, step, now); continue; }
      const t = Math.min(1, (f - p.strip.at + 1) / (over + 1));
      now.copy(mixPoses(now, read(p.strip, p.moves, step, next), t * t * (3 - 2 * t), new Pose(rig)));
    }
    for (const s of upper) {
      const end = endOf(s, fps);
      if (f < s.at || f > end) continue;
      const t = s.fade ? Math.min(1, (f - s.at + 1) / (s.fade + 1), (end - f + 1) / (s.fade + 1)) : 1;
      putPart(now, read(s, [], f - s.at, next), s.joints!, t * t * (3 - 2 * t));
    }
    writeFrame(out, f, now);
  }
  return out;
}

/** Two strips made of one, cut on a frame of the stage. */
export function splitStrip(s: Strip, frame: number, fps: number): [Strip, Strip] | null {
  if (s.times > 1 || frame <= s.at || frame >= endOf(s, fps)) return null;
  const own = Math.round(s.from + (frame - s.at) * s.speed * (s.motion.fps / fps));
  if (own <= s.from || own >= s.to) return null;
  return [{ ...s, to: own }, { ...s, id: crypto.randomUUID(), at: frame, from: own }];
}
/** The strips one after another without gaps, each lying over the one before by `overlap` frames. */
export function closeGaps(strips: readonly Strip[], fps: number, overlap = 0): Strip[] {
  let end = 0;
  const main = strips.filter((s) => !s.joints).sort((a, b) => a.at - b.at).map((s, n) => {
    const moved = { ...s, at: n ? Math.max(0, end - overlap) : 0 };
    end = endOf(moved, fps);
    return moved;
  });
  return [...main, ...strips.filter((s) => s.joints)];
}
