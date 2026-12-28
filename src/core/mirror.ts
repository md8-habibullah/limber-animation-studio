import { Quaternion } from "three";
import { FACE_TWINS } from "./face";
import { twinByName } from "./match";
import { type Motion, sampleMotion, writeFrame } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

const known = new WeakMap<Rig, number[]>();
/**
 * For each bone the one on the other side, or the bone itself when it is in the middle. What the
 * parts of the body say comes first, then the names, then where the bones stand.
 */
export function twins(rig: Rig): number[] {
  let all = known.get(rig);
  if (all) return all;
  const parts = Object.entries(rig.parts ?? {});
  const sides = new Map(parts.flatMap(([part, name]) => {
    const other = /_[lr]$/.test(part) ? rig.parts![part.replace(/_([lr])$/, (_, s: string) => (s === "l" ? "_r" : "_l"))] : undefined;
    return other ? [[rig.find(name), rig.find(other)] as const] : [];
  }));
  const middle = new Set(parts.filter(([p]) => !/_[lr]$/.test(p)).map(([, name]) => rig.find(name)));
  const rest = new Pose(rig);
  const at = rig.bones.map((_, i) => rest.getWorldPos(i));
  const near = 0.02 * Math.max(...at.map((p) => p.y), 0.1);
  const across = (i: number) => (Math.abs(at[i]!.x) < near ? i : at.findIndex((p, k) => k !== i && Math.hypot(p.x + at[i]!.x, p.y - at[i]!.y, p.z - at[i]!.z) < near));
  all = rig.bones.map((_, i) => {
    if (middle.has(i)) return i;
    const other = sides.get(i) ?? twinByName(rig, i);
    if (other >= 0) return other;
    const by = across(i);
    return by >= 0 && !sides.has(by) ? by : i;
  });
  // Two bones that do not name each other are no pair.
  all = all.map((k, i) => (all![k] === i ? k : i));
  known.set(rig, all);
  return all;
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
