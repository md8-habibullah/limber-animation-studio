import { Vector3 } from "three";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/** One leg, from where it leaves the body down to its tip. */
interface Leg { readonly path: readonly number[]; readonly top: Vector3; readonly tip: Vector3 }

const middle = (a: Vector3, b: Vector3) => a.clone().add(b).multiplyScalar(0.5);

/**
 * Finds an animal's four legs in a skeleton. Their names differ from file to file, so the legs are
 * told by where they stand: the front ones are nearer the head, and left is left of the way it looks.
 * Front legs carry an arm's names, as Limber's own animals have them.
 */
export function fourLegs(rig: Rig, head: number): Map<string, number> | null {
  const rest = new Pose(rig);
  const at = rig.bones.map((_, i) => rest.getWorldPos(i));
  const low = Math.min(...at.map((p) => p.y));
  const tall = Math.max(...at.map((p) => p.y)) - low;
  if (!(tall > 0) || at[head]!.y - low < tall * 0.25) return null;
  const high = (i: number) => at[i]!.y - low;
  const up = (i: number) => rig.bones[i]!.parent;
  const leaves = rig.bones.map((_, i) => i).filter((i) => !rig.bones.some((b) => b.parent === i));

  // A leg is known by its lowest bone that is well above the floor. All its toes share that one.
  const tips = new Map<number, number>();
  for (const leaf of leaves) {
    if (high(leaf) > tall * 0.16 || /tail/i.test(rig.bones[leaf]!.name) || rig.isUnder(leaf, head)) continue;
    let knee = up(leaf);
    while (knee >= 0 && high(knee) < tall * 0.17) knee = up(knee);
    if (knee < 0) continue;
    const was = tips.get(knee);
    if (was === undefined || high(leaf) < high(was) - tall * 0.01) tips.set(knee, leaf);
  }
  if (tips.size !== 4) return null;
  const all = [...tips.values()];
  const legs = all.map((tip): Leg => {
    const path = [tip];
    for (let i = up(tip); i >= 0 && !rig.isUnder(head, i) && !all.some((t) => t !== tip && rig.isUnder(t, i)); i = up(i)) path.unshift(i);
    return { path, top: at[path[0]!]!, tip: at[tip]! };
  });

  // The two of a pair are as far from the head as each other.
  const off = (a: Leg, b: Leg) => Math.abs(a.top.distanceTo(at[head]!) - b.top.distanceTo(at[head]!)) + 0.5 * Math.abs(a.tip.distanceTo(at[head]!) - b.tip.distanceTo(at[head]!));
  const [a, b, c, d] = legs as [Leg, Leg, Leg, Leg];
  const pairs = ([[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]] as [Leg, Leg][][]).sort((x, y) => x.reduce((n, p) => n + off(...p), 0) - y.reduce((n, p) => n + off(...p), 0))[0]!;
  const flat = (p: [Leg, Leg]) => middle(middle(p[0].top, p[1].top), middle(p[0].tip, p[1].tip)).setY(0);
  const [front, back] = pairs.sort((x, y) => flat(x).distanceTo(at[head]!.clone().setY(0)) - flat(y).distanceTo(at[head]!.clone().setY(0))) as [[Leg, Leg], [Leg, Leg]];
  const ahead = flat(front).sub(flat(back));
  if (ahead.length() < tall * 0.15) return null;
  const left = new Vector3(0, 1, 0).cross(ahead.normalize());

  const found = new Map<string, number>();
  for (const [pair, names] of [[front, ["clavicle", "upperarm", "lowerarm", "hand"]], [back, ["", "thigh", "calf", "foot"]]] as const) {
    const side = middle(pair[0].top, pair[0].tip).sub(middle(pair[1].top, pair[1].tip)).dot(left);
    if (Math.abs(side) < tall * 0.03) return null;
    for (const leg of pair) {
      const s = (leg === pair[0]) === side > 0 ? "l" : "r";
      const hip = high(leg.path[0]!);
      // Two joints in one place, such as a handle and the foot on it, count as one.
      const joints = leg.path.filter((i, n) => n === 0 || at[i]!.distanceTo(at[leg.path[n - 1]!]!) > hip * 0.05);
      let toe = joints.findIndex((i) => high(i) < hip * 0.16);
      if (toe < 0) toe = joints.length - 1;
      // An animal walks on its toes. The hock, or the wrist, is the joint above them.
      const end = toe > 2 && high(joints[toe - 1]!) < hip * (pair === back ? 0.52 : 0.42) && high(joints[toe - 2]!) < hip * 0.9 ? toe - 1 : toe;
      if (end < 2) return null;
      found.set(`${names[3]}_${s}`, joints[end]!).set(`${names[2]}_${s}`, joints[end - 1]!).set(`${names[1]}_${s}`, joints[end - 2]!);
      if (names[0] && end > 2) found.set(`${names[0]}_${s}`, joints[end - 3]!);
      if (pair === back && end < toe) found.set(`toe_${s}`, joints[toe]!);
    }
  }
  return found;
}
