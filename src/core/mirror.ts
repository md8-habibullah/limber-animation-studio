import { Quaternion } from "three";
import { FACE_TWINS } from "./face";
import { type Motion, sampleMotion, writeFrame } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/** The bone on the other side, or the bone itself when it is in the middle. */
export function twins(rig: Rig): number[] {
  return rig.bones.map(({ name }, i) => {
    const other = name
      .replace(/(^|[_.\- ])([lr])$/i, (_, gap: string, s: string) => gap + ({ l: "r", r: "l", L: "R", R: "L" })[s])
      .replace(/Left|Right/, (s) => (s === "Left" ? "Right" : "Left"))
      .replace(/(^|CC_Base_)([LR])_/, (_, front: string, s: string) => `${front}${s === "L" ? "R" : "L"}_`);
    const at = rig.find(other);
    return at < 0 ? i : at;
  });
}

/** Swaps left and right. The body must stand facing along Z at rest, as every rig read here does. */
export function mirrorPose(rig: Rig, pose: Pose, twin = twins(rig), rest = new Pose(rig)): Pose {
  const out = new Pose(rig);
  const q = new Quaternion();
  for (let i = 0; i < rig.size; i++) {
    const from = twin[i]!;
    pose.getWorldRot(from, q).multiply(rest.getWorldRot(from).invert());
    q.set(q.x, -q.y, -q.z, q.w).multiply(rest.getWorldRot(i));
    out.setWorldRot(i, q);
    const [a, b] = [pose.pos.subarray(from * 3, from * 3 + 3), rest.pos.subarray(from * 3, from * 3 + 3)];
    if (a.some((v, k) => Math.abs(v - b[k]!) > 1e-5)) {
      const place = pose.getWorldPos(from);
      place.x = -place.x;
      out.setWorldPos(i, place);
    }
  }
  FACE_TWINS.forEach((from, i) => { out.face[i] = pose.face[from]!; });
  return out;
}

export function mirrorMotion(rig: Rig, motion: Motion): Motion {
  const out = { ...motion, name: `${motion.name} mirrored`, pos: motion.pos.slice(), rot: motion.rot.slice(), ...(motion.face && { face: motion.face.slice() }) };
  const [twin, rest, pose] = [twins(rig), new Pose(rig), new Pose(rig)];
  for (let f = 0; f < motion.frames; f++)
    writeFrame(out, f, mirrorPose(rig, sampleMotion({ ...motion, loop: false }, f, pose), twin, rest));
  return out;
}
