import { Bone, Box3, BufferAttribute, Group, type Object3D, Skeleton, SkinnedMesh, Vector3 } from "three";
import { ANIMALS, type AnimalShape, joints } from "./animals";
import { type Skin, skinsOf, solidOf, type Stand, type Surface } from "./skins";
import type { Solid } from "./solid";

/*
 * Gives a model of a four-legged animal a skeleton. It has the same bones as the animals made in Limber,
 * so every gait works on it. The animal stands on the floor and looks toward +Z.
 */

export type Spots = ReadonlyMap<string, Vector3>;
export interface Beast { readonly at: Spots; readonly shape: AnimalShape; /** Off when four legs, a back and a head were not seen. */ readonly sure: boolean }

const median = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]!;
const parentOf = new Map(joints(ANIMALS.dog!).filter((j) => !j.name.startsWith("ear")).map((j) => [j.name, j.parent]));
/** The joints a person can move, in the order of the skeleton. */
export const BEAST_JOINTS: readonly string[] = [...parentOf.keys()].filter((n) => n !== "root");

/** Stands an animal the right way round: long from front to back, with the higher end in front. */
export function standBeast(model: Object3D): Stand {
  const box = new Box3().setFromObject(model);
  const tall = box.max.y - box.min.y;
  // In metres, or in centimetres as many files are.
  const height = tall > 0.12 && tall < 4 ? tall : tall >= 12 && tall < 400 ? tall / 100 : 1;
  let best: { stand: Stand; score: number } | null = null;
  for (const round of [0, 1, 2, 3]) {
    const stand: Stand = { tip: 0, round, height };
    const solid = solidOf(skinsOf(model, stand), height, 60);
    // More of it reaches out over the front feet, with neck and head, than over the hind feet.
    let [front, back, first, last] = [0, 0, -Infinity, Infinity];
    each(solid, (p) => { if (p.y < height * 0.09) { first = Math.max(first, p.z); last = Math.min(last, p.z); } });
    const edge = (first - last) * 0.06;
    each(solid, (p) => { if (p.y > height * 0.25) { if (p.z > first + edge) front++; else if (p.z < last - edge) back++; } });
    const score = (solid.nz > solid.nx ? 1e7 : 0) + front - back;
    if (!best || score > best.score) best = { stand, score };
  }
  return best!.stand;
}

function each(solid: Solid, job: (p: Vector3) => void): void {
  const p = new Vector3();
  for (let i = 0; i < solid.inside.length; i++) if (solid.inside[i]) job(solid.centre(i, p));
}

/** Finds the joints in the shape. */
export function findBeast(solid: Solid, name: string): Beast {
  const cells: Vector3[] = [];
  each(solid, (p) => cells.push(p.clone()));
  const all = solid.from.y + (solid.ny - 1) * solid.cell;
  const step = solid.cell * 1.5;
  // The feet: what touches the floor, split between front and back where the gap is.
  const low = cells.filter((p) => p.y < all * 0.09);
  const zs = low.map((p) => p.z).sort((a, b) => a - b);
  let split = 0, widest = -1;
  const bins = 40, [z0, z1] = [zs[0]!, zs.at(-1)!];
  const count = new Array<number>(bins).fill(0);
  for (const z of zs) count[Math.min(bins - 1, Math.floor(((z - z0) / (z1 - z0 || 1)) * bins))]!++;
  for (let b = 1; b < bins; b++) {
    const left = count.slice(0, b).reduce((s, n) => s + n, 0) / zs.length;
    const mean = (from: number, to: number) => { let [s, n] = [0, 0]; for (let k = from; k < to; k++) { s += count[k]! * k; n += count[k]!; } return n ? s / n : 0; };
    const between = left * (1 - left) * (mean(0, b) - mean(b, bins)) ** 2;
    if (between > widest) { widest = between; split = z0 + ((z1 - z0) * b) / bins; }
  }
  const footOf = (front: boolean, side: number) => low.filter((p) => p.z > split === front && p.x * side > 0);
  const feet = [footOf(false, 1), footOf(false, -1), footOf(true, 1), footOf(true, -1)];
  const sureFeet = feet.every((f) => f.length > 3);
  const mid = (list: readonly Vector3[], or: Vector3) => (list.length ? list.reduce((s, p) => s.add(p), new Vector3()).divideScalar(list.length) : or);
  const [bz, fz] = [median([...feet[0]!, ...feet[1]!].map((p) => p.z).concat(sureFeet ? [] : [z0])), median([...feet[2]!, ...feet[3]!].map((p) => p.z).concat(sureFeet ? [] : [z1]))];
  const span = Math.max(fz - bz, all * 0.2);

  // The back above the legs, and the belly between them.
  const wall = (z: number, high: boolean) => { let y = high ? 0 : Infinity; for (const p of cells) if (Math.abs(p.z - z) < step && Math.abs(p.x) < step) y = high ? Math.max(y, p.y) : p.y > all * 0.16 ? Math.min(y, p.y) : y; return Number.isFinite(y) ? y : all * 0.5; };
  const middle = (bz + fz) / 2;
  const spineTop = wall(middle, true);
  // A raised neck or tail above the legs is not the back.
  const [topB, topF] = [Math.min(wall(bz + span * 0.08, true), spineTop * 1.2), Math.min(wall(fz - span * 0.06, true), spineTop * 1.2)];
  const [hip, shoulder] = [topB / 1.12, topF / 0.98];
  const [back, front] = [bz + 0.07 * hip, fz + 0.012 * shoulder];
  const deep = (z: number, top: number) => Math.min(Math.max((top - wall(z, false)) / 2, top * 0.12), top * 0.36);
  const [rump, belly, chest] = [deep(back, topB), deep(middle, spineTop), deep(front, topF)];

  // The head: the nose is farthest in front, the skull is below the ears.
  const base = new Vector3(0, shoulder * 0.9, front + chest * 0.42);
  const ahead = cells.filter((p) => p.z > base.z + chest * 0.3 && p.y > all * 0.3);
  const nose = ahead.length ? ahead.reduce((a, p) => (p.z > a.z ? p : a)).clone() : base.clone().add(new Vector3(0, 0, chest));
  const high = ahead.length ? ahead.reduce((a, p) => (p.y > a.y ? p : a)) : nose;
  const skullZ = Math.min(high.z, base.z + (nose.z - base.z) * 0.72);
  const column = ahead.filter((p) => Math.abs(p.z - skullZ) < step && Math.abs(p.x) < step * 1.5);
  const skull = column.length ? new Vector3(0, median(column.map((p) => p.y)), skullZ) : base.clone().lerp(nose, 0.6);
  nose.x = 0;
  const [neckWay, headWay] = [skull.clone().sub(base), nose.clone().sub(skull)];
  const angle = (v: Vector3) => (Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180) / Math.PI;

  // The tail, from where it begins to its tip, through the middle of what lies between.
  const root = new Vector3(0, hip * 1.06, back - rump * 0.82);
  const behind = cells.filter((p) => p.z < root.z - rump * 0.3 && Math.abs(p.x) < rump * 0.8);
  const tip = behind.length ? behind.reduce((a, p) => (p.distanceToSquared(root) > a.distanceToSquared(root) ? p : a)).clone().setX(0) : root.clone();
  // A stub of a tail hardly shows, and what lies behind it is the wide end of the body.
  const wide = Math.max(0, ...behind.filter((p) => Math.abs(p.distanceTo(root) - tip.distanceTo(root) * 0.7) < solid.cell * 2).map((p) => Math.abs(p.x)));
  if (wide > rump * 0.4 || tip.distanceTo(root) < hip * 0.1) tip.copy(root).add(new Vector3(0, -0.4, -0.9).multiplyScalar(hip * 0.1));
  const tail = tip.distanceTo(root);
  const alongTail = (t: number) => { const near = behind.filter((p) => Math.abs(p.distanceTo(root) - tail * t) < solid.cell * 2); return mid(near, root.clone().lerp(tip, t)).setX(0); };

  const kind = hip > 0.75 ? ANIMALS.horse! : ANIMALS.dog!;
  const shape: AnimalShape = {
    ...kind, name, hip, shoulder, length: Math.max(front - back, span * 0.5), chest, belly, rump, neck: neckWay.length(), neckRise: angle(neckWay),
    head: headWay.length() / 0.72, headDrop: -angle(headWay), tail,
  };
  const at = new Map(joints(shape).filter((j) => parentOf.has(j.name)).map((j) => [j.name, j.name === "root" ? j.at : j.at.clone().add(new Vector3(0, 0, (back + front) / 2))]));
  at.set("neck_01", base).set("neck_02", base.clone().lerp(skull, 0.5)).set("head", skull);
  at.set("tail_01", root);
  for (const n of [1, 2, 3]) at.set(`tail_0${n + 1}`, alongTail(n / 4));
  // Legs follow the middle of the real ones, below the body.
  for (const [n, s] of ([["l", 1], ["r", -1]] as const).entries()) for (const [names, top, from] of [[["calf", "foot", "ball"], topB - rump * 2, 0], [["upperarm", "lowerarm", "hand", "paw"], topF - chest * 2, 2]] as const) {
    const foot = mid(feet[from + n]!, new Vector3(s[1] * rump * 0.5, 0, from ? fz : bz));
    for (const part of [...names, ...(from ? ["clavicle"] : ["thigh"])]) {
      const p = at.get(`${part}_${s[0]}`)!;
      const slice = p.y < top * 1.02 ? cells.filter((c) => Math.abs(c.y - p.y) < step && c.x * s[1] > 0 && Math.abs(c.z - p.z) < hip * 0.2) : [];
      if (slice.length) { const m = mid(slice, p); p.set(m.x, p.y, m.z); } else p.x = foot.x * (part === "clavicle" ? 0.75 : 1);
    }
  }
  return { at, shape, sure: sureFeet && hip > all * 0.25 && nose.z > front && span > all * 0.2 };
}

/** Which bones hold each point of the skin: those that are near on a way through the inside of the body. */
export async function bindBeast(skin: Surface, solid: Solid, at: Spots, progress: (done: number) => Promise<void> | void = () => {}): Promise<{ index: Uint16Array; weight: Float32Array }> {
  const names = [...parentOf.keys()];
  const count = skin.points.length / 3;
  const ways: { n: number; far: Float32Array; /** For a leg, which side it is on and how far from the middle, and where it and the other pair stand. */ leg: number; z: number; other: number }[] = [];
  const after = (name: string) => names.filter((n) => parentOf.get(n) === name);
  for (const [n, name] of names.entries()) {
    if (name === "root") continue;
    const from = at.get(name)!;
    const parent = at.get(parentOf.get(name)!)!;
    // A bone reaches to the next joint. The hips and the chest do not reach into the legs.
    const next = after(name).filter((c) => (name === "pelvis" ? c === "spine_01" : name === "spine_03" ? c === "neck_01" : true)).map((c) => at.get(c)!);
    const ends = next.length ? next : [from.clone().add(from.clone().sub(parent).setLength(name === "head" ? from.distanceTo(parent) * 0.9 : from.distanceTo(parent) * 0.5))];
    const seeds = new Set<number>();
    for (const to of ends) { const many = Math.max(2, Math.ceil(from.distanceTo(to) / solid.cell)); for (let k = 0; k <= many; k++) seeds.add(solid.nearest(from.clone().lerp(to, k / many))); }
    const far = solid.distances(seeds);
    const mine = new Float32Array(count);
    // A leg does not hold the skin of the leg beside it, also where the two touch.
    const side = /^(thigh|calf|foot|ball|clavicle|upperarm|lowerarm|hand|paw)_([lr])$/.exec(name)?.[2];
    const over = side ? Math.abs(from.x) * 0.15 : 0;
    for (let i = 0; i < count; i++) {
      const x = skin.points[i * 3]!;
      mine[i] = side && (side === "l" ? x < -over : x > over) ? Infinity : solid.blend(far, x, skin.points[i * 3 + 1]!, skin.points[i * 3 + 2]!);
    }
    const hind = /^(thigh|calf|foot|ball)/.test(name);
    ways.push({ n, far: mine, leg: side ? from.x : 0, z: at.get(hind ? "thigh_l" : "upperarm_l")!.z, other: at.get(hind ? "upperarm_l" : "thigh_l")!.z });
    await progress((n / names.length) * 0.9);
  }
  // The shares of all bones, evened out along the skin so that it bends softly.
  const wide = ways.length;
  let share = new Float32Array(count * wide);
  for (let i = 0; i < count; i++) {
    let least = Infinity;
    for (const { far } of ways) if (far[i]! < least) least = far[i]!;
    if (!Number.isFinite(least)) { share[i * wide] = 1; continue; }
    let sum = 0;
    ways.forEach(({ far, leg, z, other }, k) => {
      // On the middle line of the belly the back holds the skin, and not the legs, which pull it left and right in turn.
      const toward = (skin.points[i * 3 + 2]! - z) / (other - z);
      const out = leg ? Math.min(1, Math.max(0.02, skin.points[i * 3]! / leg / 0.8)) * Math.min(1, Math.max(0.02, (0.55 - toward) / 0.3)) : 1;
      const w = Number.isFinite(far[i]!) ? Math.max(0, ((least + solid.cell) / (far[i]! + solid.cell)) ** 6 - 0.04) * out * out : 0;
      share[i * wide + k] = w;
      sum += w;
    });
    for (let k = 0; k < wide; k++) share[i * wide + k]! /= sum;
  }
  const { corners } = skin;
  for (let round = 0; round < 14; round++) {
    const next = share.slice();
    const met = new Float32Array(count).fill(1);
    for (let c = 0; c < corners.length; c += 3) for (let e = 0; e < 3; e++) {
      const [a, b] = [corners[c + e]!, corners[c + ((e + 1) % 3)]!];
      met[a]!++; met[b]!++;
      for (let k = 0; k < wide; k++) { next[a * wide + k]! += share[b * wide + k]!; next[b * wide + k]! += share[a * wide + k]!; }
    }
    for (let i = 0; i < count; i++) for (let k = 0; k < wide; k++) next[i * wide + k]! /= met[i]!;
    share = next;
    if (round % 3 === 2) await progress(0.9 + round / 100);
  }
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const near = ways.map(({ n }, k) => ({ n, w: share[i * wide + k]! })).sort((a, b) => b.w - a.w).slice(0, 4);
    const sum = near.reduce((s, { w }) => s + w, 0);
    near.forEach(({ n, w }, k) => { index[i * 4 + k] = n; weight[i * 4 + k] = w / sum; });
  }
  return { index, weight };
}

/** Builds the animal: the skeleton through the joints and the skin bound to it. */
export async function giveBeastSkeleton(skins: readonly Skin[], skin: Surface, solid: Solid, at: Spots, progress?: (done: number) => Promise<void> | void): Promise<Group> {
  const bones = new Map<string, Bone>();
  for (const [name, parent] of parentOf) {
    const bone = new Bone();
    bone.name = name;
    bone.position.copy(at.get(name)!);
    if (parent) { bone.position.sub(at.get(parent)!); bones.get(parent)!.add(bone); }
    bones.set(name, bone);
  }
  const model = new Group();
  model.name = "Character";
  model.add(bones.get("root")!);
  model.updateMatrixWorld(true);
  const skeleton = new Skeleton([...bones.values()]);
  const holds = await bindBeast(skin, solid, at, progress);
  let n = 0;
  for (const piece of skins) {
    const many = piece.geometry.getAttribute("position").count;
    const [index, weight] = [new Uint16Array(many * 4), new Float32Array(many * 4)];
    const same = piece.held ? null : skin.same[n];
    for (let i = 0; i < many; i++) {
      // What is carried, such as a saddle, sits on the back.
      if (!same) { index[i * 4] = [...bones.keys()].indexOf("spine_02"); weight[i * 4] = 1; continue; }
      const id = same[i]!;
      index.set(holds.index.subarray(id * 4, id * 4 + 4), i * 4);
      weight.set(holds.weight.subarray(id * 4, id * 4 + 4), i * 4);
    }
    n++;
    const mesh = new SkinnedMesh(piece.geometry.clone().setAttribute("skinIndex", new BufferAttribute(index, 4)).setAttribute("skinWeight", new BufferAttribute(weight, 4)), piece.material);
    mesh.name = piece.name;
    model.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(skeleton);
  }
  return model;
}
