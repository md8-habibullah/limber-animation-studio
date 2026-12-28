import { PropertyBinding } from "three";
import { Humanoid } from "./humanoid";
import type { Rig } from "./rig";

/** Whose names for the bones a file uses. `own` leaves them as they are. */
export const NAME_STYLES = ["own", "unreal", "unity", "godot", "mixamo", "vrm"] as const;
export type NameStyle = (typeof NAME_STYLES)[number];

const FINGER_STEPS = ["Proximal", "Intermediate", "Distal"];
/** Godot and VRM call the first bone of a thumb the metacarpal. */
const THUMB_STEPS = ["Metacarpal", "Proximal", "Distal"];
const BODY: Record<string, string> = {
  root: "Root", pelvis: "Hips", neck: "Neck", head: "Head", clavicle: "Shoulder", upperarm: "UpperArm", lowerarm: "LowerArm", hand: "Hand", thigh: "UpperLeg", calf: "LowerLeg", foot: "Foot", toe: "Toes",
};
const MIXAMO: Record<string, string> = {
  pelvis: "Hips", neck: "Neck", head: "Head", clavicle: "Shoulder", upperarm: "Arm", lowerarm: "ForeArm", hand: "Hand", thigh: "UpLeg", calf: "Leg", foot: "Foot", toe: "ToeBase",
};
const small = (word: string) => word[0]!.toLowerCase() + word.slice(1);

/** What a part of the body is called in a style, or null where the style has no word for it. */
function nameOf(part: string, style: Exclude<NameStyle, "own">): string | null {
  const [, word, n, s] = /^([a-z]+)(\d)?(?:_([lr]))?$/.exec(part)!;
  const side = s === "l" ? "Left" : s === "r" ? "Right" : "";
  if (style === "unreal") return n ? `${word}_0${n}_${s}` : word === "toe" ? `ball_${s}` : word === "neck" ? "neck_01" : part;
  if (style === "mixamo") {
    if (n) return `mixamorig:${side}Hand${word![0]!.toUpperCase()}${word!.slice(1)}${n}`;
    return MIXAMO[word!] ? `mixamorig:${side}${MIXAMO[word!]}` : null;
  }
  const finger = word === "pinky" ? "Little" : `${word![0]!.toUpperCase()}${word!.slice(1)}`;
  const steps = word === "thumb" && style !== "unity" ? THUMB_STEPS : FINGER_STEPS;
  const name = n ? `${side}${finger}${steps[Number(n) - 1]}` : `${side}${BODY[word!]}`;
  return style === "vrm" ? (word === "root" ? null : small(name)) : name;
}

/** Which bones of a spine are its three known ones, from the hips up. Longer spines have more between them. */
export function threeOf(spine: readonly number[]): number[] {
  return spine.length <= 3 ? [...spine] : [spine[0]!, spine[spine.length >> 1]!, spine.at(-1)!];
}

/**
 * Every bone's name in a style, in the order of the rig. Bones that are no part of a body, such as
 * a tail or a twist helper, keep their own, and so does an animal.
 */
export function namesFor(rig: Rig, style: NameStyle): string[] {
  const names = rig.bones.map((b) => b.name);
  if (style === "own") return names;
  const body = new Humanoid(rig);
  if (body.missing().length || body.fourLegged) return names;
  const given = new Map<number, string>();
  for (const part of ["root", ...Humanoid.order]) {
    const bone = body.find(part);
    const name = bone < 0 ? null : nameOf(part, style);
    if (name) given.set(bone, name);
  }
  if (style === "unreal") body.spine.forEach((b, i) => given.set(b, `spine_${String(i + 1).padStart(2, "0")}`));
  else if (style === "mixamo") body.spine.forEach((b, i) => given.set(b, `mixamorig:Spine${i || ""}`));
  else threeOf(body.spine).forEach((b, i) => given.set(b, style === "vrm" ? ["spine", "chest", "upperChest"][i]! : ["Spine", "Chest", "UpperChest"][i]!));
  const taken = new Set([...given.values()].map((n) => n.toLowerCase()));
  return names.map((own, i) => {
    const name = given.get(i);
    if (name) return name;
    let free = own;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${own}_${n}`;
    taken.add(free.toLowerCase());
    return free;
  });
}

/** A name as three.js reads it from a file, without the signs it cannot keep. */
export const readName = (name: string): string => PropertyBinding.sanitizeNodeName(name);
