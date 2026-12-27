import { Vector3 } from "three";
import type { Limb } from "./ik";
import { Pose } from "./pose";
import type { Rig } from "./rig";

export type Side = "l" | "r";
const FINGERS = ["thumb", "index", "middle", "ring", "pinky"] as const;

/** Names other tools give each part, with side, prefix and separators already removed. */
const PARTS: Record<string, string> = {
  root: "root", pelvis: "pelvis", hips: "pelvis", hip: "pelvis",
  neck: "neck", neck01: "neck", neck1: "neck", necktwist01: "neck", head: "head",
  clavicle: "clavicle", shoulder: "clavicle", upperarm: "upperarm", arm: "upperarm",
  lowerarm: "lowerarm", forearm: "lowerarm", hand: "hand",
  thigh: "thigh", upleg: "thigh", upperleg: "thigh", calf: "calf", leg: "calf", lowerleg: "calf", shin: "calf",
  foot: "foot", ball: "toe", toebase: "toe", toe: "toe", toes: "toe",
};

function partOf(boneName: string): string | null {
  const name = boneName.replace(/^.*[:|]/, "").replace(/^mixamorig\d*/i, "").replace(/^CC_Base_/i, "");
  let side = "";
  let rest = name;
  const front = /^(left|right)(.+)$/i.exec(name) ?? /^([LR])_(.+)$/.exec(name);
  const back = /^(.+?)[_.\- ](l|r|left|right)$/i.exec(name);
  if (front) [side, rest] = [front[1]!, front[2]!];
  else if (back) [rest, side] = [back[1]!, back[2]!];
  side = side ? `_${side[0]!.toLowerCase()}` : "";
  rest = rest.toLowerCase().replace(/[_.\- ]/g, "");
  if (!side && /^(spine\d*|waist|chest|upperchest)$/.test(rest)) return "spine";
  const finger = /^(?:hand)?(thumb|index|middle|mid|ring|pinky|little)0?([123])$/.exec(rest);
  if (finger && side) {
    const which = { mid: "middle", little: "pinky" }[finger[1]!] ?? finger[1]!;
    return `${which}${finger[2]}${side}`;
  }
  const part = PARTS[rest];
  if (!part) return null;
  const paired = !["root", "pelvis", "neck", "head"].includes(part);
  return paired === Boolean(side) ? part + side : null;
}

/** Which bone of a rig is which part of a person. */
export class Humanoid {
  private readonly parts = new Map<string, number>();
  readonly spine: readonly number[];
  private four: boolean | undefined;

  constructor(readonly rig: Rig) {
    const spine: number[] = [];
    rig.bones.forEach((bone, i) => {
      const part = partOf(bone.name);
      if (part === "spine") spine.push(i);
      else if (part && !this.parts.has(part)) this.parts.set(part, i);
    });
    this.spine = spine;
  }

  find(part: string): number {
    return this.parts.get(part) ?? -1;
  }

  need(part: string): number {
    const i = this.find(part);
    if (i < 0) throw new Error(`Could not find the ${part.replace("_l", " (left)").replace("_r", " (right)")} in this skeleton.`);
    return i;
  }

  /** The parts a body needs before motion can be moved onto or off it. */
  missing(): string[] {
    const paired = ["upperarm", "lowerarm", "hand", "thigh", "calf", "foot"];
    return ["pelvis", "head", ...paired.flatMap((p) => [`${p}_l`, `${p}_r`])].filter((p) => this.find(p) < 0);
  }

  /** An animal on four legs, whose front legs carry an arm's names. */
  get fourLegged(): boolean {
    if (this.four === undefined) {
      const rest = new Pose(this.rig);
      this.four = !this.missing().length && rest.getWorldPos(this.need("hand_l")).y < 0.45 * rest.getWorldPos(this.need("pelvis")).y;
    }
    return this.four;
  }

  arm(side: Side): Limb {
    return { upper: this.need(`upperarm_${side}`), lower: this.need(`lowerarm_${side}`), end: this.need(`hand_${side}`), bend: new Vector3(0, 0, -1) };
  }
  leg(side: Side): Limb {
    return { upper: this.need(`thigh_${side}`), lower: this.need(`calf_${side}`), end: this.need(`foot_${side}`), bend: new Vector3(0, 0, 1) };
  }

  /** Part names in order from the hips out, spine bones left out. */
  static readonly order: readonly string[] = [
    "pelvis", "neck", "head",
    ...(["l", "r"] as const).flatMap((s) => [
      ...["clavicle", "upperarm", "lowerarm", "hand", "thigh", "calf", "foot", "toe"].map((p) => `${p}_${s}`),
      ...FINGERS.flatMap((f) => [1, 2, 3].map((n) => `${f}${n}_${s}`)),
    ]),
  ];

  /**
   * The part a bone points toward, used to line up two bodies that rest in different poses.
   * Collarbones, necks and feet have none: every body rests with them level, but skeletons put
   * their joints in such different places that the line between them says nothing about the pose.
   */
  static aimOf(part: string): string | null {
    const [name, side] = part.split("_") as [string, string?];
    const next: Record<string, string> = {
      upperarm: "lowerarm", lowerarm: "hand", hand: "middle1",
      thigh: "calf", calf: "foot", 
    };
    const finger = /^(\D+)([12])$/.exec(name);
    const to = finger ? `${finger[1]}${Number(finger[2]) + 1}` : next[name];
    return to ? to + (side ? `_${side}` : "") : null;
  }
}
