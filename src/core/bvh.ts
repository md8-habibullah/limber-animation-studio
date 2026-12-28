import { Euler, Quaternion, Vector3 } from "three";
import { Humanoid } from "./humanoid";
import { type Motion, sampleMotion } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

const CENTIMETRES = 100;
const round = (v: number) => { const text = v.toFixed(5).replace(/\.?0+$/, ""); return text === "-0" ? "0" : text; };

export interface Written { readonly data: Uint8Array; /** What each bone is called in the file. Null for those left out. */ readonly names: readonly (string | null)[] }

/**
 * A BVH file, in centimetres. It holds a skeleton and one animation, and only its hips travel, so
 * it starts at the hips and what carries them goes into their own travel.
 */
export function bvhOf(rig: Rig, motion: Motion, names: readonly string[] = rig.bones.map((b) => b.name)): Written {
  const hips = Math.max(new Humanoid(rig).find("pelvis"), 0);
  const rest = new Pose(rig);
  const used = new Set<string>();
  const called = rig.bones.map((_, i): string | null => {
    if (!rig.isUnder(i, hips)) return null;
    // Spaces end a name here.
    const plain = names[i]!.replace(/\s+/g, "_");
    let name = plain;
    for (let n = 2; used.has(name); n++) name = `${plain}_${n}`;
    used.add(name);
    return name;
  });
  const order: number[] = [];
  const lines = ["HIERARCHY"];
  const numbers = (v: Vector3) => v.toArray().map((n) => round(n * CENTIMETRES)).join(" ");
  const place = new Vector3();
  const write = (bone: number, depth: number) => {
    const [out, inside] = ["  ".repeat(depth), "  ".repeat(depth + 1)];
    order.push(bone);
    // The way to the parent in the world, since every bone counts as unturned at rest here.
    const up = rig.bones[bone]!.parent;
    const offset = bone === hips ? place.set(0, 0, 0) : rest.getWorldPos(bone, place).sub(rest.getWorldPos(up));
    lines.push(`${out}${bone === hips ? "ROOT" : "JOINT"} ${called[bone]}`, `${out}{`, `${inside}OFFSET ${numbers(offset)}`,
      `${inside}CHANNELS ${bone === hips ? "6 Xposition Yposition Zposition" : "3"} Zrotation Xrotation Yrotation`);
    const kids = rig.bones.flatMap((b, i) => (b.parent === bone ? [i] : []));
    for (const k of kids) write(k, depth + 1);
    // A last bone goes on the way it came.
    if (!kids.length) lines.push(`${inside}End Site`, `${inside}{`, `${inside}  OFFSET ${numbers(offset.length() > 1e-4 ? offset.multiplyScalar(0.6) : offset.set(0, 0.05, 0))}`, `${inside}}`);
    lines.push(`${out}}`);
  };
  write(hips, 0);
  lines.push("MOTION", `Frames: ${motion.frames}`, `Frame Time: ${(1 / motion.fps).toFixed(8)}`);
  const pose = new Pose(rig);
  const still = { ...motion, loop: false };
  const back = rig.bones.map((_, i) => rest.getWorldRot(i).invert());
  const turned = rig.bones.map(() => new Quaternion());
  const angle = new Euler();
  for (let f = 0; f < motion.frames; f++) {
    sampleMotion(still, f, pose);
    const row = [numbers(pose.getWorldPos(hips))];
    for (const i of order) {
      pose.getWorldRot(i, turned[i]!).multiply(back[i]!);
      const local = i === hips ? turned[i]!.clone() : turned[rig.bones[i]!.parent]!.clone().invert().multiply(turned[i]!);
      angle.setFromQuaternion(local, "ZXY");
      row.push([angle.z, angle.x, angle.y].map((v) => round((v * 180) / Math.PI)).join(" "));
    }
    lines.push(row.join(" "));
  }
  return { data: new TextEncoder().encode(`${lines.join("\n")}\n`), names: called };
}
