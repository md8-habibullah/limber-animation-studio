import { Vector3 } from "three";
import type { Limb } from "./ik";
import { FINGERS, NEEDED, partLabel, partsByName } from "./match";
import { Pose } from "./pose";
import type { Rig } from "./rig";

export type Side = "l" | "r";
export interface Stand { readonly side: Side; readonly front: boolean; readonly limb: Limb; readonly toe: number }
/** Which bone of a rig is which part of a person. */
export class Humanoid {
  private readonly parts = new Map<string, number>();
  readonly spine: readonly number[];
  private four: boolean | undefined;
  private plain: string[] | undefined;

  constructor(readonly rig: Rig) {
    const spine: [number, number][] = [];
    for (const [part, name] of Object.entries(rig.parts ?? partsByName(rig))) {
      const bone = rig.find(name);
      if (bone < 0) continue;
      const n = /^spine(\d+)$/.exec(part)?.[1];
      if (n) spine.push([Number(n), bone]);
      else this.parts.set(part, bone);
    }
    this.spine = spine.sort((a, b) => a[0] - b[0]).map(([, bone]) => bone);
  }

  find(part: string): number {
    return this.parts.get(part) ?? -1;
  }

  /** Every part that has a bone, with that bone. */
  *pairs(): Generator<[part: string, bone: number]> {
    yield* this.parts;
    for (const [i, bone] of this.spine.entries()) yield [`spine${i + 1}`, bone];
  }

  /** What people call a bone, such as "Left hand". A bone that is no part of a person keeps its own name. */
  nameOf(bone: number): string {
    if (!this.plain) {
      this.plain = this.rig.bones.map((b) => b.name);
      if (!this.missing().length && !this.fourLegged) for (const [part, i] of this.pairs()) this.plain[i] = partLabel(part);
    }
    return this.plain[bone]!;
  }

  need(part: string): number {
    const i = this.find(part);
    if (i < 0) throw new Error(`Could not find this part in the skeleton: ${partLabel(part)}.`);
    return i;
  }

  /** The parts a body needs before motion can be moved onto or off it. */
  missing(): string[] {
    return NEEDED.filter((p) => this.find(p) < 0);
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

  /** The limbs a body stands on, two legs or four, each with the bone that touches the floor. */
  stands(): Stand[] {
    const under = (bone: number) => this.rig.bones.findIndex((b) => b.parent === bone);
    return (this.fourLegged ? [false, true] : [false]).flatMap((front) => (["l", "r"] as const).map((side) => {
      const limb = front ? this.arm(side) : this.leg(side);
      const toe = front ? under(limb.end) : this.find(`toe_${side}`);
      return { side, front, limb, toe: toe >= 0 ? toe : limb.end };
    }));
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
