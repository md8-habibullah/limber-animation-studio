import { Vector3 } from "three";
import { playAfter } from "../core/blend";
import { Humanoid } from "../core/humanoid";
import { mirrorMotion } from "../core/mirror";
import { type Motion, withFrames } from "../core/motion";
import { Pose } from "../core/pose";
import { inPlace } from "../core/retarget";
import type { Rig } from "../core/rig";
import { Director } from "./director";
import { closeLoop, fitJumps, followThrough, pinFeet, setWeight, smoothTurns } from "./physics";
import { exaggerate, type Part, type Posture, posture, retime, retimePart, steer, type Timing, UPRIGHT } from "./shape";

/* The tools as they are used, several steps in the right order. The panels and the commands both run these. */

export interface Reshape extends Timing {
  /** What comes before and after these frames stays, instead of being cut off. */
  readonly rest: boolean;
  /** Seconds the last of these frames is held still. */
  readonly hold: number;
  readonly amounts: Readonly<Record<Part, number>>;
  readonly posture: Posture;
  /** Degrees to its left of forward. */
  readonly direction: number;
}
export const EVEN: Readonly<Record<Part, number>> = { arms: 1, back: 1, head: 1, legs: 1 };
export const asItIs = (motion: Motion): Reshape => ({ from: 0, to: motion.frames - 1, speed: 1, reverse: false, rest: false, hold: 0, amounts: { ...EVEN }, posture: { ...UPRIGHT }, direction: 0 });

export function reshape(rig: Rig, motion: Motion, set: Reshape): Motion {
  const whole = set.from === 0 && set.to === motion.frames - 1 && set.speed === 1 && !set.reverse;
  if (set.rest && set.reverse) throw new Error("Playing backward works on what is cut out, or on the whole. A few frames turned round in the middle would not join the rest.");
  let m = whole || set.rest ? motion : retime(rig, motion, set);
  if (set.rest ? set.speed !== 1 || set.hold : set.hold) m = retimePart(rig, m, set.rest ? set : { from: 0, to: m.frames - 1, speed: 1, hold: set.hold });
  // An animal keeps to its timing: the rest is about a body with two arms.
  if (new Humanoid(rig).fourLegged) return m;
  if (Object.values(set.amounts).some((v) => v !== 1)) m = exaggerate(rig, m, set.amounts);
  if (Object.values(set.posture).some(Boolean)) m = posture(rig, m, set.posture);
  return steer(rig, m, set.direction);
}

export interface Weight {
  readonly kilograms: number;
  readonly follow: number;
  readonly smooth: number;
  readonly jumps: number;
  readonly pin: boolean;
  readonly loop: boolean;
  readonly still: boolean;
}
export const NO_WEIGHT: Weight = { kilograms: 75, follow: 0, smooth: 0, jumps: 0, pin: false, loop: false, still: false };

/** Smoothing comes first and the feet nearly last, since every step before would move them again. */
export function giveWeight(rig: Rig, motion: Motion, set: Weight): Motion {
  let m = set.smooth ? smoothTurns(motion, set.smooth) : motion;
  if (set.kilograms !== NO_WEIGHT.kilograms) m = setWeight(rig, m, set.kilograms);
  if (set.jumps) m = fitJumps(rig, m, set.jumps);
  if (set.follow) m = followThrough(rig, m, set.follow);
  if (set.pin) m = pinFeet(rig, m);
  if (set.loop) m = closeLoop(rig, m);
  return set.still ? inPlace(rig, m) : m;
}

export interface JoinStep { readonly motion: Motion; readonly over: number; readonly times: number }
export function joinAll(rig: Rig, steps: readonly JoinStep[]): Motion | null {
  let made: Motion | null = null;
  for (const s of steps)
    for (let n = 0; n < s.times; n++) made = made ? playAfter(rig, made, s.motion, n ? 0 : s.over) : { ...s.motion, loop: false };
  return made && { ...made, name: steps.length > 1 ? `${steps[0]!.motion.name} to ${steps.at(-1)!.motion.name.toLowerCase()}` : made.name };
}

/** One-off moves while walking, by the name of the library animation. */
export const MOVES = [["jump", "Jump_Start", "Jump"], ["roll", "Roll", "Roll"], ["punch", "Punch_Cross", "Punch"], ["swing", "Sword_Attack", "Swing"], ["reach", "Interact", "Reach out"]] as const;
export type Move = (typeof MOVES)[number][0];
export interface Stop { readonly to: readonly number[]; readonly run?: boolean; readonly wait?: number; readonly then?: Move }

/** Walks from place to place, as if someone steered. */
export function walkPath(rig: Rig, [idle, walk, run]: readonly [Motion, Motion, Motion], moves: ReadonlyMap<Move, Motion>, path: readonly Stop[], name: string): Motion {
  const director = new Director(rig, idle, walk, run);
  const poses = [new Pose(rig).copy(director.pose)];
  const most = 120 * director.fps;
  const step = (x: number, z: number, fast: boolean) => {
    poses.push(new Pose(rig).copy(director.step({ x, z, run: fast })));
    if (poses.length > most) throw new Error("This path takes longer than two minutes. Make it shorter, or cut it in two.");
  };
  const goal = new Vector3();
  for (const stop of path) {
    goal.set(stop.to[0]!, 0, stop.to[1]!);
    // He slows down over a stretch, so he lets go before he is there. He also gives up when he only circles it.
    const slack = stop.run ? 0.55 : 0.2;
    let best = Infinity;
    for (let since = 0; since < 45;) {
      const way = goal.clone().sub(director.place);
      const far = way.length();
      if (far < slack) break;
      if (far < best - 0.01) { best = far; since = 0; } else since++;
      way.normalize();
      step(way.x, way.z, Boolean(stop.run));
    }
    if (stop.then) { director.perform(moves.get(stop.then)!); while (director.acting) step(0, 0, false); }
    for (let n = Math.round((stop.wait ?? 0) * director.fps); n > 0; n--) step(0, 0, false);
  }
  for (let n = 0; n < 15; n++) step(0, 0, false);
  return withFrames(idle, poses, { name, loop: false, fps: director.fps });
}

/** Left and right swapped, all the way through. */
export const mirrored = (rig: Rig, motion: Motion): Motion => ({ ...mirrorMotion(rig, motion), name: `${motion.name} mirrored` });
