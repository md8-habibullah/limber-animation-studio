import { Bone, BufferAttribute, Group, Quaternion, Skeleton, SkinnedMesh, Vector3 } from "three";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";
import { bindSkin, type Holds, type Joints } from "./bind";
import { sprinkle } from "./points";
import type { Skin, Surface } from "./skins";
import type { Solid } from "./solid";

type Plan = readonly (readonly [name: string, parent: string | null, aim: string | null])[];
/** Each bone after the one it hangs from, and the joint it points to or, for the last one, away from. */
function bonesOf(joints: Joints): Plan {
  return [
    ["root", null, null], ["pelvis", "root", "spine_01"], ["spine_01", "pelvis", "spine_02"], ["spine_02", "spine_01", "spine_03"], ["spine_03", "spine_02", "neck_01"],
    ["neck_01", "spine_03", null], ["Head", "neck_01", null],
    ...(["l", "r"] as const).flatMap((s): Plan => {
      const fingers = joints.fingers[s].length ? joints.fingers[s].map((f) => f.name) : ["middle"];
      const to = fingers.includes("middle") ? "middle" : fingers.at(-1)!;
      return [
        [`clavicle_${s}`, "spine_03", null], [`upperarm_${s}`, `clavicle_${s}`, `lowerarm_${s}`], [`lowerarm_${s}`, `upperarm_${s}`, `hand_${s}`], [`hand_${s}`, `lowerarm_${s}`, `${to}_01_${s}`],
        ...fingers.flatMap((f): Plan => [[`${f}_01_${s}`, `hand_${s}`, `${f}_02_${s}`], [`${f}_02_${s}`, `${f}_01_${s}`, `${f}_03_${s}`], [`${f}_03_${s}`, `${f}_02_${s}`, `${f}_02_${s}`]]),
        [`thigh_${s}`, "pelvis", `calf_${s}`], [`calf_${s}`, `thigh_${s}`, `foot_${s}`], [`foot_${s}`, `calf_${s}`, null], [`ball_${s}`, `foot_${s}`, null],
      ];
    }),
  ];
}

/** The bone that holds each carried thing: the one that holds the skin where the thing touches it. */
function holdersOf(skins: readonly Skin[], skin: Surface, holds: Holds, names: readonly string[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const thing of new Set(skins.map((s) => s.held ?? 0))) {
    if (!thing) continue;
    const parts = skins.filter((s) => s.held === thing).map((s) => sprinkle(s.geometry.getAttribute("position").array, s.geometry.index!.array, 200).at);
    const count = skin.points.length / 3;
    const away = new Float32Array(count).fill(Infinity);
    let least = Infinity;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [skin.points[i * 3]!, skin.points[i * 3 + 1]!, skin.points[i * 3 + 2]!];
      for (const at of parts) for (let k = 0; k < at.length; k += 3) { const d = (at[k]! - x) ** 2 + (at[k + 1]! - y) ** 2 + (at[k + 2]! - z) ** 2; if (d < away[i]!) away[i] = d; }
      least = Math.min(least, away[i]!);
    }
    const reach = (Math.sqrt(least) + 0.015) ** 2;
    const votes = new Map<string, number>();
    for (let i = 0; i < count; i++) if (away[i]! <= reach) for (let k = i * 4; k < i * 4 + 4; k++) {
      // What is held by the fingers stays with the hand, or it would swing when one finger moves.
      const name = names[holds.index[k]!]!.replace(/^(thumb|index|middle|ring|pinky)_\d+/, "hand");
      votes.set(name, (votes.get(name) ?? 0) + holds.weight[k]!);
    }
    out.set(thing, names.indexOf([...votes].sort((a, b) => b[1] - a[1])[0]![0]));
  }
  return out;
}

/**
 * Builds the character: a skeleton through the joints, turned the way the library's own skeleton is,
 * and the skin bound to it. What it carries is fixed to one bone.
 */
export async function giveSkeleton(skins: readonly Skin[], skin: Surface, solid: Solid, joints: Joints, like: Rig, progress: (done: number) => Promise<void> | void = () => {}): Promise<Group> {
  const rest = new Pose(like);
  const bones = new Map<string, Bone>();
  const world = new Map<string, Quaternion>();
  const plan = bonesOf(joints);
  for (const [name, parent, aim] of plan) {
    const bone = new Bone();
    bone.name = name;
    const i = like.need(name);
    const turn = rest.getWorldRot(i);
    if (aim) {
      const was = rest.getWorldPos(like.need(aim)).sub(rest.getWorldPos(i)).normalize();
      turn.premultiply(new Quaternion().setFromUnitVectors(was, joints.at.get(aim)!.clone().sub(joints.at.get(name)!).normalize())).normalize();
    }
    world.set(name, turn);
    const up = parent ? world.get(parent)!.clone().invert() : new Quaternion();
    bone.quaternion.copy(up).multiply(turn);
    bone.position.copy(joints.at.get(name)!).sub(parent ? joints.at.get(parent)! : new Vector3()).applyQuaternion(up);
    if (parent) bones.get(parent)!.add(bone);
    bones.set(name, bone);
  }
  const model = new Group();
  model.name = "Character";
  model.add(bones.get("root")!);
  model.updateMatrixWorld(true);
  const list = [...bones.values()];
  const skeleton = new Skeleton(list);
  const names = plan.map(([n]) => n);
  const holds = await bindSkin(skin, solid, joints, names, progress);
  const holders = holdersOf(skins, skin, holds, names);
  skins.forEach((piece, n) => {
    const count = piece.geometry.getAttribute("position").count;
    const index = new Uint16Array(count * 4);
    const weight = new Float32Array(count * 4);
    if (piece.held) for (let i = 0; i < count; i++) { index[i * 4] = holders.get(piece.held)!; weight[i * 4] = 1; }
    else skin.same[n]!.forEach((id, i) => { index.set(holds.index.subarray(id * 4, id * 4 + 4), i * 4); weight.set(holds.weight.subarray(id * 4, id * 4 + 4), i * 4); });
    const geometry = piece.geometry.clone().setAttribute("skinIndex", new BufferAttribute(index, 4)).setAttribute("skinWeight", new BufferAttribute(weight, 4));
    const mesh = new SkinnedMesh(geometry, piece.material);
    mesh.name = piece.name;
    model.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(skeleton);
  });
  return model;
}
