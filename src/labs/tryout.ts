import { Quaternion, Vector3 } from "three";
import { Humanoid, type Side } from "../core/humanoid";
import type { Motion } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";

const SIDES = [["l", 1], ["r", -1]] as const;
const DEG = Math.PI / 180;
type Bend = (at: Tools) => void;
interface Tools {
  /** Points a bone's length some way, given in the body's own directions: to its left, up and ahead. */
  aim(part: string, next: string, to: readonly [number, number, number]): void;
  /** Turns a part and all that hangs from it about a direction, by degrees. */
  turn(part: string, about: readonly [number, number, number], degrees: number): void;
  curl(side: Side, degrees: number): void;
}

/** The hardest things a skin is asked to do, in turn. */
const STRETCHES: readonly (readonly [name: string, bend: Bend])[] = [
  ["Arms up", (t) => { for (const [s, k] of SIDES) t.aim(`upperarm_${s}`, `lowerarm_${s}`, [k * 0.35, 1, 0]); }],
  ["Arms ahead", (t) => { for (const [s, k] of SIDES) t.aim(`upperarm_${s}`, `lowerarm_${s}`, [k * 0.15, 0, 1]); }],
  ["Elbows", (t) => { for (const [s, k] of SIDES) { t.aim(`upperarm_${s}`, `lowerarm_${s}`, [k, -0.1, 0]); t.aim(`lowerarm_${s}`, `hand_${s}`, [-k * 0.35, 0.25, 1]); } }],
  ["Fists", (t) => { for (const [s, k] of SIDES) { t.aim(`upperarm_${s}`, `lowerarm_${s}`, [k, -0.6, 0.3]); t.curl(s, 75); } }],
  ["Sitting", (t) => { for (const [s, k] of SIDES) { t.aim(`upperarm_${s}`, `lowerarm_${s}`, [k * 0.35, -1, 0]); t.aim(`thigh_${s}`, `calf_${s}`, [k * 0.12, 0, 1]); t.aim(`calf_${s}`, `foot_${s}`, [0, -1, 0]); } }],
  ["Legs apart", (t) => { for (const [s, k] of SIDES) t.aim(`thigh_${s}`, `calf_${s}`, [k * 0.8, -1, 0]); }],
  ["Twist", (t) => { for (const p of ["spine1", "spine2", "spine3"]) t.turn(p, [0, 1, 0], 14); t.turn("head", [0, 1, 0], 45); for (const [s, k] of SIDES) t.aim(`upperarm_${s}`, `lowerarm_${s}`, [k, -0.5, 0]); }],
];

/** A slow run through poses that show at once whether a skin follows its skeleton. */
export function stretches(rig: Rig, fps = 30): Motion {
  const body = new Humanoid(rig);
  const rest = new Pose(rig);
  const left = rest.getWorldPos(body.need("thigh_l")).sub(rest.getWorldPos(body.need("thigh_r"))).setY(0).normalize();
  const up = new Vector3(0, 1, 0);
  const ahead = left.clone().cross(up);
  const world = ([x, y, z]: readonly [number, number, number]) => new Vector3().addScaledVector(left, x).addScaledVector(up, y).addScaledVector(ahead, z).normalize();
  const poses = STRETCHES.map(([, bend]) => {
    const pose = new Pose(rig);
    const turn = (bone: number, by: Quaternion) => pose.setWorldRot(bone, pose.getWorldRot(bone).premultiply(by));
    bend({
      aim: (part, next, to) => {
        const [a, b] = [body.need(part), body.need(next)];
        turn(a, new Quaternion().setFromUnitVectors(pose.getWorldPos(b).sub(pose.getWorldPos(a)).normalize(), world(to)));
      },
      turn: (part, about, degrees) => { const spine = /^spine(\d)$/.exec(part); const b = spine ? (body.spine[Number(spine[1]) - 1] ?? -1) : body.find(part); if (b >= 0) turn(b, new Quaternion().setFromAxisAngle(world(about), degrees * DEG)); },
      curl: (side, degrees) => {
        const wrist = pose.getWorldPos(body.need(`hand_${side}`));
        const at = (part: string) => (body.find(`${part}_${side}`) < 0 ? null : pose.getWorldPos(body.need(`${part}_${side}`)));
        const [index, little] = [at("index1") ?? at("middle1"), at("pinky1") ?? at("ring1")];
        const along = (at("middle1") ?? index)?.sub(wrist).normalize();
        if (!along) return;
        // From the little finger to the first one lies across the palm. A mitten's palm faces down.
        const about = index && little && index.distanceTo(little) > 1e-4 ? index.sub(little).normalize() : ahead.clone();
        for (const f of ["index", "middle", "ring", "pinky"]) for (const n of [1, 2, 3]) { const b = body.find(`${f}${n}_${side}`); if (b >= 0) turn(b, new Quaternion().setFromAxisAngle(about, (side === "l" ? -1 : 1) * degrees * DEG * (n === 1 ? 0.9 : 1))); }
      },
    });
    return pose;
  });
  // Every pose is held for a moment, with an easy way from one to the next and back to the start.
  const [move, hold] = [Math.round(fps * 0.6), Math.round(fps * 0.5)];
  const stops = [rest, ...poses, rest];
  const frames = (stops.length - 1) * (move + hold) + 1;
  const out: Motion = { name: "Stretching", fps, frames, loop: true, bones: rig.size, rot: new Float32Array(frames * rig.size * 4), pos: new Float32Array(frames * rig.size * 3) };
  const [a, b] = [new Quaternion(), new Quaternion()];
  for (let f = 0; f < frames; f++) {
    const n = Math.min(Math.floor(f / (move + hold)), stops.length - 2);
    const u = Math.min((f - n * (move + hold)) / move, 1);
    const ease = u * u * (3 - 2 * u);
    for (let i = 0; i < rig.size; i++) {
      a.fromArray(stops[n]!.rot, i * 4).slerp(b.fromArray(stops[n + 1]!.rot, i * 4), ease).toArray(out.rot, (f * rig.size + i) * 4);
      for (let k = 0; k < 3; k++) out.pos[(f * rig.size + i) * 3 + k] = rest.pos[i * 3 + k]!;
    }
  }
  return out;
}
/** The middle of each hold in `stretches`, with what is shown there. */
export const stretchStops = (fps = 30): { frame: number; label: string }[] =>
  STRETCHES.map(([label], n) => ({ label, frame: n * (Math.round(fps * 0.6) + Math.round(fps * 0.5)) + Math.round(fps * 0.85) }));
/** What is being shown at a frame of `stretches`, for a caption. */
export function stretchAt(frame: number, fps = 30): string {
  const n = Math.floor(frame / (Math.round(fps * 0.6) + Math.round(fps * 0.5)));
  return STRETCHES[n]?.[0] ?? "Standing";
}
