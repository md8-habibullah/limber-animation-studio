import { Bone, Box3, BufferAttribute, Group, type Object3D, Skeleton, SkinnedMesh, Vector3 } from "three";
import { ANIMALS, type AnimalShape, joints } from "./animals";
import { neighbours, walk } from "./hands";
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

/**
 * How much the +Z end looks like the front. No single sign will do: a fox's tail is as thick as its head, a
 * cat holds its tail higher, and hooves have no toes. Heights are parts of the whole height.
 */
function frontness(solid: Solid, height: number): number {
  const cells: { y: number; z: number }[] = [];
  let [first, last, z0, z1] = [-Infinity, Infinity, Infinity, -Infinity];
  each(solid, (p) => {
    const [y, z] = [p.y / height, p.z / height];
    cells.push({ y, z });
    [z0, z1] = [Math.min(z0, z), Math.max(z1, z)];
    if (y < 0.09) [first, last] = [Math.max(first, z), Math.min(last, z)];
  });
  const [span, middle] = [first - last, (first + last) / 2];
  const mean = (test: (c: { y: number; z: number }) => boolean, of: "y" | "z") => { let [sum, n] = [0, 0]; for (const c of cells) if (test(c)) { sum += c[of]; n++; } return n ? sum / n : null; };
  const less = (a: number | null, b: number | null) => (a === null || b === null ? 0 : a - b);
  // Neck and head reach out over the feet, and what is high up counts more than a tail that hangs.
  let [front, back] = [0, 0];
  for (const { y, z } of cells) if (y > 0.25) { if (z > first + span * 0.06) front += y * y; else if (z < last - span * 0.06) back += y * y; }
  const reach = front + back ? (front - back) / (front + back) : 0;
  // The head is higher than the end of the back.
  const fifth = (z1 - z0) * 0.2;
  const high = less(mean((c) => c.z > z1 - fifth && c.y > 0.2, "y"), mean((c) => c.z < z0 + fifth && c.y > 0.2, "y"));
  // Toes lie in front of the ankles.
  let toes = 0;
  for (const side of [true, false]) toes += less(mean((c) => c.z > middle === side && c.y < 0.05, "z"), mean((c) => c.z > middle === side && c.y > 0.12 && c.y < 0.2, "z"));
  // The hind legs bend backward at the heel.
  const leg = (from: number, to: number) => mean((c) => c.z < last + span * 0.45 && c.z > last - span * 0.45 && c.y >= from && c.y < to, "z");
  const [paw, heel, knee] = [leg(0.02, 0.08), leg(0.1, 0.18), leg(0.26, 0.36)];
  const heels = paw === null || heel === null || knee === null ? 0 : (paw + knee) / 2 - heel;
  return reach + 2 * high + 4 * Math.min(Math.max(toes, -0.15), 0.25) + 4 * Math.min(Math.max(heels, -0.1), 0.1);
}

/** Stands an animal the right way round: long from front to back, with the head in front. */
export function standBeast(model: Object3D): Stand {
  const box = new Box3().setFromObject(model);
  const tall = box.max.y - box.min.y;
  // In metres, or in centimetres as many files are.
  const height = tall > 0.12 && tall < 4 ? tall : tall >= 12 && tall < 400 ? tall / 100 : 1;
  let best: { stand: Stand; score: number } | null = null;
  for (const round of [0, 1, 2, 3]) {
    const stand: Stand = { tip: 0, round, height };
    const solid = solidOf(skinsOf(model, stand), height, 60);
    const score = (solid.nz > solid.nx ? 100 : 0) + frontness(solid, height);
    if (!best || score > best.score) best = { stand, score };
  }
  return best!.stand;
}

function each(solid: Solid, job: (p: Vector3, cell: number) => void): void {
  const p = new Vector3();
  for (let i = 0; i < solid.inside.length; i++) if (solid.inside[i]) job(solid.centre(i, p), i);
}

/** Cells that touch each other, together. */
function lumpsOf(cells: readonly Vector3[], cell: number): Vector3[][] {
  const key = (p: Vector3, x = 0, y = 0, z = 0) => `${Math.round(p.x / cell) + x},${Math.round(p.y / cell) + y},${Math.round(p.z / cell) + z}`;
  const open = new Map(cells.map((p) => [key(p), p]));
  const out: Vector3[][] = [];
  for (const [first, p] of open) {
    open.delete(first);
    const lump = [p];
    for (const q of lump) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const k = key(q, x, y, z);
      const next = open.get(k);
      if (next) { open.delete(k); lump.push(next); }
    }
    out.push(lump);
  }
  return out;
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
  const feetOf = (of: readonly Vector3[]) => [false, true].flatMap((front) => [1, -1].map((side) => of.filter((p) => p.z > split === front && p.x * side > 0)));
  // A tail that reaches the floor lies in the middle, and is no foot.
  const lumps = lumpsOf(low, solid.cell);
  const withoutTail = feetOf(lumps.filter((l) => Math.abs(l.reduce((s, p) => s + p.x, 0) / l.length) > step).flat());
  const feet = withoutTail.every((f) => f.length > 3) ? withoutTail : feetOf(low);
  const sureFeet = feet.every((f) => f.length > 3);
  const mid = (list: readonly Vector3[], or: Vector3) => (list.length ? list.reduce((s, p) => s.add(p), new Vector3()).divideScalar(list.length) : or);
  const [bz, fz] = [median([...feet[0]!, ...feet[1]!].map((p) => p.z).concat(sureFeet ? [] : [z0])), median([...feet[2]!, ...feet[3]!].map((p) => p.z).concat(sureFeet ? [] : [z1]))];
  const span = Math.max(fz - bz, all * 0.2);

  // The back above the legs, and the belly between them.
  const wall = (z: number, high: boolean) => { let y = high ? 0 : Infinity; for (const p of cells) if (Math.abs(p.z - z) < step && Math.abs(p.x) < step) y = high ? Math.max(y, p.y) : p.y > all * 0.16 ? Math.min(y, p.y) : y; return Number.isFinite(y) ? y : all * 0.5; };
  const middle = (bz + fz) / 2;
  const spineTop = wall(middle, true);
  // Some stand with the hind feet behind the body. The hips are still inside of it.
  let end = middle;
  while (end > bz && wall(end - solid.cell, true) > spineTop * 0.7) end -= solid.cell;
  const hipZ = end > bz + solid.cell ? Math.min(end + spineTop * 0.16, middle) : bz;
  // A raised neck or tail above the legs is not the back.
  const [topB, topF] = [Math.min(wall(hipZ + span * 0.08, true), wall(hipZ + (middle - hipZ) * 0.5, true) * 1.08, spineTop * 1.2), Math.min(wall(fz - span * 0.06, true), spineTop * 1.2)];
  const [hip, shoulder] = [topB / 1.12, topF / 0.98];
  const [back, front] = [hipZ + 0.07 * hip, fz + 0.012 * shoulder];
  const deep = (z: number, top: number) => Math.min(Math.max((top - wall(z, false)) / 2, top * 0.12), top * 0.36);
  const [rump, belly, chest] = [deep(back, topB), deep(middle, spineTop), deep(front, topF)];

  // The head: the nose is farthest in front, the skull is below the ears.
  const base = new Vector3(0, shoulder * 0.9, front + chest * 0.42);
  const ahead = cells.filter((p) => p.z > base.z + chest * 0.3 && p.y > all * 0.3);
  const nose = ahead.length ? ahead.reduce((a, p) => (p.z > a.z ? p : a)).clone() : base.clone().add(new Vector3(0, 0, chest));
  // The ears tell where the skull is. Antlers do not, and stand high above it. The middle tells it then.
  const highest = (of: readonly Vector3[]) => of.reduce((a, p) => (p.y > a.y ? p : a), nose);
  const ears = highest(ahead);
  const high = ears.y - wall(ears.z, true) > hip * 0.25 ? highest(ahead.filter((p) => Math.abs(p.x) < step)) : ears;
  const skullZ = Math.min(high.z, base.z + (nose.z - base.z) * 0.72);
  // Of a neck that is held low, the highest point is where it begins. The head is as long as a head then.
  const isLow = nose.z - skullZ > hip * 0.6;
  const column = isLow ? ahead.filter((p) => Math.abs(p.x) < step * 1.5 && Math.abs(p.distanceTo(nose) - hip * 0.42) < step) : ahead.filter((p) => Math.abs(p.z - skullZ) < step && Math.abs(p.x) < step * 1.5);
  const skull = !column.length ? base.clone().lerp(nose, 0.6) : isLow ? mid(column, nose).setX(0) : new Vector3(0, median(column.map((p) => p.y)), skullZ);
  nose.x = 0;
  const [neckWay, headWay] = [skull.clone().sub(base), nose.clone().sub(skull)];
  const angle = (v: Vector3) => (Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180) / Math.PI;

  // The tail, from where it begins to its tip, through the middle of what lies between.
  let rear = back;
  while (rear > back - rump * 0.82 && solid.inside[solid.index(0, hip * 0.95, rear - solid.cell)]) rear -= solid.cell;
  const root = new Vector3(0, hip * 1.06, Math.min(back, rear + hip * 0.05));
  // It lies behind the body or stands above it, in the middle, where no leg is.
  const far = solid.distances([solid.nearest(root)]);
  const fromFeet = solid.distances(feet.slice(0, 2).flat().map((p) => solid.index(p.x, p.y, p.z)));
  // What goes on forward at the same height is a hump.
  const isHump = (y: number) => solid.inside[solid.index(0, y, back + rump)] === 1;
  const behind: { p: Vector3; far: number }[] = [];
  each(solid, (p, cell) => {
    if (Math.abs(p.x) < rump * 0.8 && far[cell]! < fromFeet[cell]! && (p.z < root.z - Math.min(rump * 0.3, hip * 0.07) || p.y > topB * 1.08 && p.z < back + rump * 0.4 && !isHump(p.y))) behind.push({ p: p.clone(), far: far[cell]! });
  });
  const inMiddle = behind.filter(({ p }) => Math.abs(p.x) < step);
  const tip = inMiddle.reduce((a, b) => (b.far > a.far ? b : a), { p: root, far: 0 });
  // A stub of a tail hardly shows, and what lies behind it is the wide end of the body.
  const wide = behind.reduce((w, b) => (Math.abs(b.far - tip.far * 0.7) < solid.cell * 2 ? Math.max(w, Math.abs(b.p.x)) : w), 0);
  const out = inMiddle.reduce((far, b) => Math.max(far, root.z - b.p.z, b.p.y - topB), 0);
  const stub = tip.far < hip * 0.1 || wide > rump * 0.4 && out < hip * 0.25 || wide > rump * 0.3 && out < hip * 0.2 && tip.far > hip * 0.4;
  const tail = stub ? hip * 0.1 : tip.far;
  const alongTail = (t: number) => (stub ? root.clone().add(new Vector3(0, -0.4, -0.9).multiplyScalar(tail * t)) : mid(behind.filter((b) => Math.abs(b.far - tail * t) < solid.cell * 2).map((b) => b.p), root.clone().lerp(tip.p, t)).setX(0));

  const kind = hip > 0.75 ? ANIMALS.horse! : ANIMALS.dog!;
  const shape: AnimalShape = {
    ...kind, name, hip, shoulder, length: Math.max(front - back, span * 0.5), chest, belly, rump, neck: neckWay.length(), neckRise: angle(neckWay),
    head: headWay.length() / 0.72, headDrop: -angle(headWay), tail,
  };
  const at = new Map(joints(shape).filter((j) => parentOf.has(j.name)).map((j) => [j.name, j.name === "root" ? j.at : j.at.clone().add(new Vector3(0, 0, (back + front) / 2))]));
  at.set("neck_01", base).set("neck_02", base.clone().lerp(skull, 0.5)).set("head", skull);
  at.set("tail_01", root);
  for (const n of [1, 2, 3]) at.set(`tail_0${n + 1}`, alongTail(n / 4));
  /** A place in front of or behind a leg goes into it. */
  const within = (p: Vector3, side: number, isFront: boolean) => {
    const row = [...new Set(cells.filter((c) => c.z > middle === isFront && c.x * side > 0 && Math.abs(c.y - p.y) < solid.cell && Math.abs(c.x - p.x) < step).map((c) => c.z))].sort((a, b) => a - b);
    let best = p.z, away = Infinity;
    for (let i = 0; i < row.length;) {
      let j = i;
      while (j + 1 < row.length && row[j + 1]! - row[j]! < solid.cell * 1.5) j++;
      const rim = (row[j]! - row[i]!) * 0.25;
      const z = Math.min(Math.max(p.z, row[i]! + rim), row[j]! - rim);
      if (Math.abs(z - p.z) < away) [best, away] = [z, Math.abs(z - p.z)];
      i = j + 1;
    }
    return away < hip * 0.25 ? best : p.z;
  };
  // Legs follow the middle of the real ones, below the body.
  for (const [n, s] of ([["l", 1], ["r", -1]] as const).entries()) for (const [names, top, from] of [[["calf", "foot", "ball"], topB - rump * 2, 0], [["upperarm", "lowerarm", "hand", "paw"], topF - chest * 2, 2]] as const) {
    const foot = mid(feet[from + n]!, new Vector3(s[1] * rump * 0.5, 0, from ? fz : bz));
    // Few stand exactly like the animals made here, so the leg first goes to where its paw is.
    const [first, paw] = [at.get(`${names[0]}_${s[0]}`)!.clone(), at.get(`${from ? "hand" : "foot"}_${s[0]}`)!.clone()];
    const usual = paw.z + (from ? 0.02 : 0.08) * hip;
    for (const part of names) { const p = at.get(`${part}_${s[0]}`)!; p.z += (foot.z - usual) * Math.min(1, Math.max(0, (first.y * 1.1 - p.y) / (first.y * 1.1 - paw.y))); }
    for (const part of [...names, ...(from ? ["clavicle"] : ["thigh"])]) {
      const p = at.get(`${part}_${s[0]}`)!;
      const slice = p.y < top * 1.02 ? cells.filter((c) => Math.abs(c.y - p.y) < step && c.x * s[1] > 0 && Math.abs(c.z - p.z) < hip * 0.2) : [];
      if (slice.length) { const m = mid(slice, p); p.set(m.x, p.y, m.z); } else p.x = foot.x * (part === "clavicle" ? 0.75 : 1);
      if (p.y < top * 1.02 || ![1, 0.7, 0.4].some((k) => solid.inside[solid.index(p.x * k, p.y, p.z)])) p.z = within(p, s[1], from > 0);
    }
  }
  return { at, shape, sure: sureFeet && hip > all * 0.25 && nose.z > front && span > all * 0.2 };
}

/**
 * The inside of the body around the hips and the back. A deep belly is nearer to knees and elbows than to
 * the line of the back, so the bones of the back are as thick as the body when the skin is shared out.
 */
function trunkOf(solid: Solid, at: Spots): (bone: string) => readonly number[] {
  const line = ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01"].map((n) => at.get(n)!);
  const slot = (z: number) => Math.round((z - solid.from.z) / solid.cell);
  const [first, last] = [slot(line[0]!.z), slot(line[4]!.z)];
  // Its top and bottom in the middle, from the hips to the chest.
  const rows = new Map<number, { low: number; high: number }>();
  const floor = line[0]!.y * 0.25;
  each(solid, (p) => {
    const k = slot(p.z);
    if (k < first || k > last || Math.abs(p.x) > solid.cell * 1.5 || p.y < floor) return;
    const row = rows.get(k);
    if (row) { row.low = Math.min(row.low, p.y); row.high = Math.max(row.high, p.y); } else rows.set(k, { low: p.y, high: p.y });
  });
  if (!rows.size) return () => [];
  // Where thighs meet in the middle, or a neck rises, the body is not deeper than elsewhere.
  const usual = median([...rows.values()].map((r) => (r.high - r.low) / 2));
  const out = new Map<string, number[]>();
  each(solid, (p, cell) => {
    const row = rows.get(slot(p.z));
    if (!row) return;
    const top = Math.min(row.high, line[0]!.y + (line[3]!.y - line[0]!.y) * ((p.z - line[0]!.z) / (line[3]!.z - line[0]!.z)) + usual * 0.4);
    const half = Math.min((top - row.low) / 2, usual * 1.15);
    if ((p.x / (half * 0.6)) ** 2 + ((p.y - top + half) / (half * 0.78)) ** 2 > 1) return;
    const bone = ["pelvis", "spine_01", "spine_02", "spine_03"][Math.max(0, line.findLastIndex((j) => p.z >= j.z))] ?? "spine_03";
    const list = out.get(bone);
    if (list) list.push(cell); else out.set(bone, [cell]);
  });
  return (bone) => out.get(bone) ?? [];
}

/** Which bones hold each point of the skin: those that are near on a way through the inside of the body. */
export async function bindBeast(skin: Surface, solid: Solid, at: Spots, progress: (done: number) => Promise<void> | void = () => {}): Promise<{ index: Uint16Array; weight: Float32Array }> {
  const names = [...parentOf.keys()];
  const count = skin.points.length / 3;
  // Legs that touch are one inside the body, but far apart along the skin: from a paw it goes up its own leg first.
  const paws = ["ball_l", "ball_r", "paw_l", "paw_r"];
  const near = neighbours(count, skin.corners);
  const point = (i: number) => new Vector3(skin.points[i * 3]!, skin.points[i * 3 + 1]!, skin.points[i * 3 + 2]!);
  const along = paws.map((paw) => {
    const [away, to] = [new Float32Array(count), at.get(paw)!];
    for (let i = 0; i < count; i++) away[i] = point(i).distanceTo(to);
    const least = away.reduce((a, b) => Math.min(a, b), Infinity);
    return walk(skin.points, near, [...away.keys()].filter((i) => away[i]! < least * 1.3), solid.cell);
  });
  const closest = Float32Array.from({ length: count }, (_, i) => Math.min(...along.map((a) => a[i]!)));
  const ways: { n: number; far: Float32Array; /** For a leg, which side it is on and how far from the middle, and where it and the other pair stand. */ leg: number; z: number; other: number }[] = [];
  const core = trunkOf(solid, at);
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
    for (const cell of core(name)) seeds.add(cell);
    const far = solid.distances(seeds);
    const mine = new Float32Array(count);
    // A leg does not hold the skin of the leg beside it, also where the two touch.
    const side = /^(thigh|calf|foot|ball|clavicle|upperarm|lowerarm|hand|paw)_([lr])$/.exec(name)?.[2];
    const over = side ? Math.abs(from.x) * 0.15 : 0;
    const own = side ? along[paws.indexOf(`${/^(thigh|calf|foot|ball)/.test(name) ? "ball" : "paw"}_${side}`)]! : null;
    for (let i = 0; i < count; i++) {
      const x = skin.points[i * 3]!;
      // Another leg is clearly nearer along the skin, so this is the skin of that one.
      if (own && closest[i]! < own[i]! * 0.6) { mine[i] = Infinity; continue; }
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
  // Over a long edge the bend is wide as it is, so there it stays sharp. A fine skin needs more rounds to reach as far.
  const hip = at.get("pelvis")!.y;
  const tie = new Float32Array(corners.length);
  let long = 0;
  for (let c = 0; c < corners.length; c++) {
    const l = point(corners[c]!).distanceTo(point(corners[c % 3 === 2 ? c - 2 : c + 1]!)) / hip;
    long += l / corners.length;
    tie[c] = Math.exp(-((l / 0.1) ** 2) / 2);
  }
  const rounds = Math.min(40, Math.max(14, Math.round(14 * (0.045 / long) ** 2)));
  for (let round = 0; round < rounds; round++) {
    const next = share.slice();
    const met = new Float32Array(count).fill(1);
    for (let c = 0; c < corners.length; c += 3) for (let e = 0; e < 3; e++) {
      const [a, b] = [corners[c + e]!, corners[c + ((e + 1) % 3)]!];
      const t = tie[c + e]!;
      met[a]! += t; met[b]! += t;
      for (let k = 0; k < wide; k++) { next[a * wide + k]! += share[b * wide + k]! * t; next[b * wide + k]! += share[a * wide + k]! * t; }
    }
    for (let i = 0; i < count; i++) for (let k = 0; k < wide; k++) next[i * wide + k]! /= met[i]!;
    share = next;
    if (round % 3 === 2) await progress(0.9 + (round / rounds) * 0.1);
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
