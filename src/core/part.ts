import { FACE_JOINT } from "./face";
import { Humanoid } from "./humanoid";
import { FINGERS } from "./match";
import { type Motion, sampleMotion, writeFrame } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/* Parts of a body, so a tool or an animation can change some joints and leave the others alone. */

export const GROUPS = ["upper_body", "lower_body", "back", "head", "arms", "arm_l", "arm_r", "hand_l", "hand_r", "legs", "leg_l", "leg_r"] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_NAMES: Readonly<Record<Group, string>> = {
  upper_body: "Upper body", lower_body: "Hips and legs", back: "Back", head: "Neck and head", arms: "Both arms", arm_l: "Left arm", arm_r: "Right arm",
  hand_l: "Left hand", hand_r: "Right hand", legs: "Both legs", leg_l: "Left leg", leg_r: "Right leg",
};

/** Every bone from this one outward. */
export const branch = (rig: Rig, from: number): number[] => (from < 0 ? [] : rig.bones.flatMap((_, i) => (i === from || rig.isUnder(i, from) ? [i] : [])));

/** All joints, and the face. */
export const everyJoint = (rig: Rig): Set<number> => new Set([FACE_JOINT, ...rig.bones.keys()]);

/** The joints of a part of the body, with everything that hangs on them. The face goes with the head. */
export function jointsOf(body: Humanoid, group: Group): Set<number> {
  const { rig } = body;
  const out = new Set<number>();
  const add = (...bones: number[]) => { for (const b of bones) if (b >= 0) out.add(b); };
  const arm = (s: "l" | "r") => branch(rig, body.find(`clavicle_${s}`) >= 0 ? body.find(`clavicle_${s}`) : body.find(`upperarm_${s}`));
  const leg = (s: "l" | "r") => branch(rig, body.find(`thigh_${s}`));
  switch (group) {
    case "upper_body": add(...branch(rig, body.spine[0] ?? body.find("neck")), ...branch(rig, body.find("neck")), ...arm("l"), ...arm("r")); break;
    case "lower_body": add(body.find("root"), body.find("pelvis"), ...leg("l"), ...leg("r")); break;
    case "back": add(...body.spine); break;
    case "head": add(...branch(rig, body.find("neck") >= 0 ? body.find("neck") : body.find("head"))); break;
    case "arms": add(...arm("l"), ...arm("r")); break;
    case "arm_l": add(...arm("l")); break;
    case "arm_r": add(...arm("r")); break;
    case "legs": add(...leg("l"), ...leg("r")); break;
    case "leg_l": add(...leg("l")); break;
    case "leg_r": add(...leg("r")); break;
    case "hand_l": case "hand_r": {
      const side = group.at(-1)!;
      add(...branch(rig, body.find(`hand_${side}`)));
      for (const f of FINGERS) for (const n of [1, 2, 3]) add(...branch(rig, body.find(`${f}${n}_${side}`)));
    }
  }
  if (group === "head" || group === "upper_body") out.add(FACE_JOINT);
  return out;
}
/** The parts this body has. */
export const groupsOf = (body: Humanoid): Group[] => GROUPS.filter((g) => [...jointsOf(body, g)].filter((b) => b >= 0).length > (g.startsWith("hand") ? 1 : 0));

/**
 * `over` on these joints and `under` on all others, for as long as `under` is. A loop that is shorter
 * plays again and again; anything else holds its last frame. The joints keep their places in the body,
 * so an arm from another animation follows the chest it hangs on.
 */
export function onlyPart(rig: Rig, under: Motion, over: Motion, joints: ReadonlySet<number>, fade = 0): Motion {
  const out = { ...under, pos: under.pos.slice(), rot: under.rot.slice(), ...(under.face && { face: under.face.slice() }) };
  const [a, b] = [new Pose(rig), new Pose(rig)];
  for (let f = 0; f < under.frames; f++) {
    sampleMotion({ ...under, loop: false }, f, a);
    sampleMotion(over, (f / under.fps) * over.fps, b);
    const t = fade ? Math.min(1, (f + 1) / (fade + 1), (under.frames - f) / (fade + 1)) : 1;
    putPart(a, b, joints, t);
    writeFrame(out, f, a);
  }
  return out;
}
/** Moves these joints of `pose` toward how they are in `to`. */
export function putPart(pose: Pose, to: Pose, joints: Iterable<number>, t = 1): Pose {
  for (const i of joints) {
    if (i === FACE_JOINT) { for (let k = 0; k < pose.face.length; k++) pose.face[k] = pose.face[k]! * (1 - t) + to.face[k]! * t; continue; }
    for (let k = i * 3; k < i * 3 + 3; k++) pose.pos[k] = pose.pos[k]! + (to.pos[k]! - pose.pos[k]!) * t;
    let dot = 0;
    for (let k = i * 4; k < i * 4 + 4; k++) dot += pose.rot[k]! * to.rot[k]!;
    const sign = dot < 0 ? -1 : 1;
    let long = 0;
    for (let k = i * 4; k < i * 4 + 4; k++) { pose.rot[k] = pose.rot[k]! * (1 - t) + to.rot[k]! * sign * t; long += pose.rot[k]! ** 2; }
    long = Math.sqrt(long) || 1;
    for (let k = i * 4; k < i * 4 + 4; k++) pose.rot[k] = pose.rot[k]! / long;
  }
  return pose.update();
}
