import { Vector3 } from "three";
import { moveBody, standing } from "../core/blend";
import { Humanoid } from "../core/humanoid";
import { type Motion, sampleMotion, secondsOf } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";
import { plainPart } from "./posing";
import { type Contact, findContacts, LYING } from "./physics";

export interface Step extends Contact {
  /** Centimetres the foot moves over the floor while it should stand. */
  readonly slides: number;
}
export interface Jolt { readonly frame: number; readonly part: string; readonly degrees: number }
export interface Measured {
  readonly seconds: number;
  readonly steps: readonly Step[];
  /** The deepest a foot goes under the floor, in centimetres, and when. */
  readonly under: { readonly cm: number; readonly frame: number } | null;
  readonly jolts: readonly Jolt[];
  /** Centimetres between the first and the last frame, wherever they are furthest apart. */
  readonly seam: number;
  /** Metres from start to end, and metres a second. */
  readonly travels: number;
  readonly speed: number;
  /** Metres a second the floor would have to pass by under a walk on the spot. */
  readonly treadmill: number;
  /** The first and last frame on which the body lies or sits on the floor. */
  readonly down: { readonly from: number; readonly to: number } | null;
  /** Height of the hips in centimetres. */
  readonly hips: { readonly low: number; readonly high: number; readonly rest: number };
}

const middle = (v: readonly number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** What can be said about an animation in numbers. */
export function measure(rig: Rig, motion: Motion): Measured {
  const body = new Humanoid(rig);
  const poses = Array.from({ length: motion.frames }, (_, f) => sampleMotion({ ...motion, loop: false }, f, new Pose(rig)));
  const hip = body.need("pelvis");
  const at = poses.map((p) => p.getWorldPos(hip));
  const flat = (v: Vector3) => v.clone().setY(0);
  const travels = flat(at.at(-1)!).distanceTo(flat(at[0]!));
  const seconds = secondsOf(motion);

  const rest = new Pose(rig);
  const toeOf = (c: { side: "l" | "r"; front: boolean }) => {
    const end = body.need(`${c.front ? "hand" : "foot"}_${c.side}`);
    const toe = c.front ? rig.bones.findIndex((b) => b.parent === end) : body.find(`toe_${c.side}`);
    return toe >= 0 ? toe : end;
  };
  // On someone who lies or sits on the floor, feet carry nothing and may slide.
  const tall = rest.getWorldPos(hip).y;
  const low = at.map((v) => v.y < tall * LYING);
  const contacts = findContacts(rig, motion, true).flatMap((c) => {
    let [from, to] = [c.from, c.to];
    while (from <= to && low[from]) from++;
    while (to >= from && low[to]) to--;
    return to - from >= 2 && !low.slice(from, to).includes(true) ? [{ ...c, from, to }] : [];
  });
  // A walk on the spot moves its feet back at one speed, as on a treadmill.
  const still = motion.loop && travels < 0.1 && seconds > 0;
  const speeds = !still ? [] : contacts.flatMap((c) => { const toe = toeOf(c); return Array.from({ length: c.to - c.from }, (_, n) => flat(poses[c.from + n + 1]!.getWorldPos(toe)).sub(flat(poses[c.from + n]!.getWorldPos(toe))).multiplyScalar(motion.fps)); });
  const floor = new Vector3(middle(speeds.map((v) => v.x)), 0, middle(speeds.map((v) => v.z)));
  if (floor.length() < 0.25) floor.set(0, 0, 0);
  const steps = contacts.map((c): Step => {
    const toe = toeOf(c);
    const start = flat(poses[c.from]!.getWorldPos(toe));
    let most = 0;
    for (let f = c.from; f <= c.to; f++) most = Math.max(most, flat(poses[f]!.getWorldPos(toe)).sub(start).addScaledVector(floor, -(f - c.from) / motion.fps).length());
    return { ...c, slides: most * 100 };
  });

  let under: Measured["under"] = null;
  const ends = (["l", "r"] as const).flatMap((side) => (body.fourLegged ? [false, true] : [false]).map((front) => toeOf({ side, front })));
  poses.forEach((p, frame) => { for (const toe of ends) { const cm = (rest.getWorldPos(toe).y - p.getWorldPos(toe).y) * 100; if (cm > 2 && cm > (under?.cm ?? 0)) under = { cm, frame }; } });

  const named = new Map<number, string>();
  for (const part of Humanoid.order) if (!/\d/.test(part) && body.find(part) >= 0) named.set(body.find(part), plainPart(part));
  for (const b of body.spine) named.set(b, "back");
  const jolts: Jolt[] = [];
  for (const [bone, part] of named) {
    if (part.startsWith("toes")) continue; // They snap flat in any run.
    const at = poses.map((p) => p.getWorldRot(bone));
    const turn = (f: number, g: number) => (at[f] && at[g] ? (at[f]!.angleTo(at[g]!) * 180) / Math.PI : 0);
    for (let f = 2; f < at.length - 1; f++) {
      const by = turn(f - 1, f);
      if (by <= 25) continue;
      const [before, after, later] = [turn(f - 2, f - 1), turn(f, f + 1), turn(f + 1, f + 2)];
      // A quick move gathers speed over a few frames. A jump comes out of nothing, and either stays or goes straight back.
      const stays = by > 5 * Math.max(before, after);
      const returns = by > 5 * Math.max(before, later, turn(f - 1, f + 1)) && after > by / 2;
      if (stays || returns) jolts.push({ frame: f, part, degrees: by });
    }
  }
  // One jump shows in every bone below it. The largest of each frame stands for it.
  const most = new Map<number, Jolt>();
  for (const j of jolts) if (j.degrees > (most.get(j.frame)?.degrees ?? 0)) most.set(j.frame, j);

  const [a, b] = [poses[0]!, new Pose(rig).copy(poses.at(-1)!)];
  const [begin, end] = [standing(body, a), standing(body, b)];
  moveBody(body, b, end.place, begin.yaw - end.yaw, begin.place);
  const seam = Math.max(...[...named.keys()].map((bone) => a.getWorldPos(bone).distanceTo(b.getWorldPos(bone)))) * 100;

  const heights = at.map((v) => v.y * 100);
  return {
    seconds, steps, down: low.includes(true) ? { from: low.indexOf(true), to: low.lastIndexOf(true) } : null, under, seam, travels, speed: seconds ? travels / seconds : 0, treadmill: floor.length(),
    jolts: [...most.values()].sort((x, y) => y.degrees - x.degrees).slice(0, 8).sort((x, y) => x.frame - y.frame),
    hips: { low: Math.min(...heights), high: Math.max(...heights), rest: tall * 100 },
  };
}
