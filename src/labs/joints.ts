import { Vector3 } from "three";
import type { Joints } from "./bind";
import { fitBody, type FitPoint, Middle } from "./fit";
import { fingersOf, type Limb } from "./hands";
import type { Surface } from "./skins";
import type { Solid } from "./solid";

/** The places on a body that the rest of its skeleton is worked out from. `_l` is the body's own left. */
const PLACES = ["shoulder", "elbow", "wrist", "tip", "hip", "knee", "ankle", "toe"] as const;
export const MARKS = ["head", ...PLACES.map((p) => `${p}_l` as const), ...PLACES.map((p) => `${p}_r` as const)] as const;
export type Mark = (typeof MARKS)[number];
export type Place = readonly [x: number, y: number, z: number];
export type Marks = Readonly<Record<Mark, Place>>;
/** Joints a person has put somewhere else than the marks say, by the name of the bone. */
export type Moved = Readonly<Record<string, Place>>;

export interface Look {
  readonly marks: Marks;
  /** How unsure each place is, as a part of the height. */
  readonly doubt: Readonly<Partial<Record<Mark, number>>>;
  /** How badly a body fits. Around 1 or less is good. */
  readonly cost: number;
  /** Whether a body with two arms and two legs was seen at all. */
  readonly sure: boolean;
}

/** Looks for a body in a shape that stands on the floor facing +Z, and says where its joints are. */
export function lookAt(solid: Solid): Look {
  const { at, cost, doubt } = fitBody(new Middle(solid));
  const pick = <T>(f: (m: FitPoint) => T) => Object.fromEntries(MARKS.map((m) => [m, f(m)])) as Record<Mark, T>;
  const top = (solid.ny - 3) * solid.cell;
  const apart = (place: "shoulder" | "elbow" | "knee") => at[`${place}_l`].distanceTo(at[`${place}_r`]) / top;
  // A pole, a sword or a tree takes a body with all its limbs laid together. On real ones, also with
  // hanging arms, the elbows are at least 0.11 of the height apart, the shoulders 0.13 and the knees 0.08.
  const limbs = apart("shoulder") > 0.09 && apart("elbow") > 0.07 && apart("knee") > 0.045;
  return { marks: pick((m) => at[m].toArray() as [number, number, number]), doubt: pick((m) => doubt[m] ?? 0), cost, sure: cost < 2.2 && limbs };
}

/** Marks from an earlier version, which had no depth and no fingertips or toes, over newly found ones. */
export function withOldMarks(old: Readonly<Record<string, readonly number[]>>, found: Marks, solid: Solid): Marks {
  const out: Record<Mark, Place> = { ...found };
  for (const m of MARKS) {
    const was = old[m] ?? (m === "head" ? old.neck : undefined);
    if (was) out[m] = [was[0]!, was[1]!, was[2] ?? solid.depthAt(was[0]!, was[1]!)];
  }
  return out;
}

/** Works out every joint from the marks, with the fingers found on the skin. */
export function jointsFrom(solid: Solid, skin: Surface, marks: Marks, moved: Moved = {}): Joints {
  const top = solid.from.y + (solid.ny - 1) * solid.cell;
  const mark = (m: Mark) => new Vector3(...marks[m]);
  const at = new Map<string, Vector3>([["root", new Vector3()]]);
  const put = (name: string, p: Vector3) => { const v = moved[name] ? new Vector3(...moved[name]) : p; at.set(name, v); return v; };
  const between = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t);

  const hips = between(mark("hip_l"), mark("hip_r"), 0.5);
  const shoulders = between(mark("shoulder_l"), mark("shoulder_r"), 0.5);
  const head = put("Head", mark("head"));
  const neck = put("neck_01", between(shoulders, head, 0.37));
  const pelvis = put("pelvis", hips);
  [0.235, 0.45, 0.697].forEach((t, n) => put(`spine_0${n + 1}`, between(pelvis, neck, t)));
  const chest = at.get("spine_03")!;

  const [fingertip, toe, fingers] = [{}, {}, {}] as [Record<"l" | "r", Vector3>, Record<"l" | "r", Vector3>, Record<"l" | "r", Joints["fingers"]["l"]>];
  const trunk: Limb = { a: hips, b: neck, thick: top * 0.08 };
  const legs = (["l", "r"] as const).flatMap((s): Limb[] => [{ a: mark(`hip_${s}`), b: mark(`knee_${s}`), thick: top * 0.045 }, { a: mark(`knee_${s}`), b: mark(`ankle_${s}`), thick: top * 0.035 }]);
  const found = (["l", "r"] as const).map((s) => fingersOf(skin, mark(`wrist_${s}`), mark(`tip_${s}`), [trunk, ...legs, { a: mark(`shoulder_${s}`), b: mark(`elbow_${s}`), thick: top * 0.03 }]));
  // One or two fingers on one hand only are a cuff or a crease.
  const real = found.map((f, n) => (f.length < 4 && !found[1 - n]!.length ? [] : f));
  for (const [n, s] of (["l", "r"] as const).entries()) {
    const arm = put(`upperarm_${s}`, mark(`shoulder_${s}`));
    put(`clavicle_${s}`, between(neck, arm, 0.1).setY(neck.y - (neck.y - chest.y) * 0.17));
    put(`lowerarm_${s}`, mark(`elbow_${s}`));
    const wrist = put(`hand_${s}`, mark(`wrist_${s}`));
    const tip = mark(`tip_${s}`);
    fingertip[s] = tip;
    fingers[s] = real[n]!.map((f) => ({ ...f, joints: f.joints.map((j, k) => put(`${f.name}_0${k + 1}_${s}`, j)) as unknown as typeof f.joints }));
    if (!fingers[s].length) [0.52, 0.7, 0.86].forEach((t, k) => put(`middle_0${k + 1}_${s}`, between(wrist, tip, t)));

    put(`thigh_${s}`, mark(`hip_${s}`));
    put(`calf_${s}`, mark(`knee_${s}`));
    const ankle = put(`foot_${s}`, mark(`ankle_${s}`));
    toe[s] = mark(`toe_${s}`).setY(Math.min(marks[`toe_${s}`][1], top * 0.012));
    put(`ball_${s}`, between(ankle, toe[s], 0.66).setY(toe[s].y));
  }
  return { at, crown: new Vector3(head.x, top, head.z), fingertip, toe, fingers };
}
