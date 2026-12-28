import { Quaternion, Vector3 } from "three";
import { Humanoid } from "./humanoid";
import { FINGERS } from "./match";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/**
 * The body standing straight with its arms out to the sides and its palms down, facing the front.
 * Some files want this as the rest that every turn is counted from.
 */
export function tPose(rig: Rig): Pose {
  const body = new Humanoid(rig);
  const pose = new Pose(rig);
  const at = (part: string) => pose.getWorldPos(body.need(part));
  const low = Math.min(at("foot_l").y, at("foot_r").y);
  const turn = (bone: number, by: Quaternion) => pose.setWorldRot(bone, by.multiply(pose.getWorldRot(bone)));
  /** Turns a bone so that the next one lies in this direction from it. */
  const aim = (part: string, next: string, way: Vector3) => {
    const [a, b] = [body.find(part), body.find(next)];
    if (a < 0 || b < 0) return;
    const now = pose.getWorldPos(b).sub(pose.getWorldPos(a));
    if (now.length() > 1e-5) turn(a, new Quaternion().setFromUnitVectors(now.normalize(), way));
  };
  for (const s of ["l", "r"] as const) {
    const out = new Vector3(s === "l" ? 1 : -1, 0, 0);
    const down = new Vector3(0, -1, 0);
    aim(`thigh_${s}`, `calf_${s}`, down);
    aim(`calf_${s}`, `foot_${s}`, down);
    if (body.find(`toe_${s}`) >= 0) {
      const foot = at(`toe_${s}`).sub(at(`foot_${s}`)).setY(0);
      if (foot.length() > 1e-4) turn(body.need(`foot_${s}`), new Quaternion().setFromUnitVectors(foot.normalize(), new Vector3(0, 0, 1)));
    }
    aim(`upperarm_${s}`, `lowerarm_${s}`, out);
    aim(`lowerarm_${s}`, `hand_${s}`, out);
    aim(`hand_${s}`, `middle1_${s}`, out);
    const [first, last] = [body.find(`index1_${s}`), [body.find(`pinky1_${s}`), body.find(`ring1_${s}`)].find((b) => b >= 0) ?? -1];
    if (first >= 0 && last >= 0) {
      // With the palm down, the index finger is the front one.
      const across = pose.getWorldPos(first).sub(pose.getWorldPos(last)).setX(0);
      if (across.length() > 1e-4) turn(body.need(`hand_${s}`), new Quaternion().setFromUnitVectors(across.normalize(), new Vector3(0, 0, 1)));
    }
    for (const f of FINGERS) {
      const way = f === "thumb" ? new Vector3(out.x, 0, 1).normalize() : out;
      aim(`${f}1_${s}`, `${f}2_${s}`, way);
      aim(`${f}2_${s}`, `${f}3_${s}`, way);
    }
  }
  const hips = body.need("pelvis");
  return pose.setWorldPos(hips, pose.getWorldPos(hips).add(new Vector3(0, low - Math.min(at("foot_l").y, at("foot_r").y), 0)));
}
