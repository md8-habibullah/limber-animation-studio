import { Vector3 } from "three";
import { spread } from "./fit";
import { type Finger, neighbours } from "./hands";
import { tied } from "./points";
import type { Surface } from "./skins";
import type { Solid } from "./solid";

type Side = "l" | "r";
const SIDES = ["l", "r"] as const;
/** Every joint's place, by the name the library's own skeleton gives it, and the ends of the last bones. */
export interface Joints {
  readonly at: ReadonlyMap<string, Vector3>;
  readonly crown: Vector3;
  readonly fingertip: Readonly<Record<Side, Vector3>>;
  readonly toe: Readonly<Record<Side, Vector3>>;
  /** Empty for a hand without fingers of its own, which then bends as a mitten. */
  readonly fingers: Readonly<Record<Side, readonly Finger[]>>;
}
/** Up to four bones for every point, and how much each holds it. */
export interface Holds { readonly index: Uint16Array; readonly weight: Float32Array }

/** The parts of a body that only the joint between them may tie together. */
const TRUNK = 0;
const HEAD = 5;
const PARTS = [["clavicle", "upperarm", "lowerarm", "hand"], ["thigh", "calf", "foot", "ball"]] as const;
const partOf = (name: string): number => {
  if (name === "Head") return HEAD;
  const [bone, s] = [name.slice(0, -2), name.slice(-1)];
  const k = PARTS.findIndex((p) => (p as readonly string[]).includes(bone));
  return k < 0 || bone === "clavicle" ? TRUNK : 1 + k * 2 + (s === "l" ? 0 : 1);
};
const smooth = (t: number) => { const u = Math.min(Math.max(t, 0), 1); return u * u * (3 - 2 * u); };

/** Cells of the body in one level slice, gathered into the pieces that touch from side to side. */
export function slice(solid: Solid, y: number): { from: number; to: number; cells: number }[] {
  const { nx, ny, nz, inside, cell } = solid;
  const j = Math.min(Math.max(Math.floor((y - solid.from.y) / cell), 0), ny - 1);
  const pieces: { from: number; to: number; cells: number }[] = [];
  let open = false;
  for (let i = 0; i < nx; i++) {
    let cells = 0;
    for (let k = 0; k < nz; k++) if (inside[i + nx * (j + ny * k)]) cells++;
    if (!cells) { open = false; continue; }
    if (!open) pieces.push({ from: solid.from.x + i * cell, to: 0, cells: 0 });
    open = true;
    const p = pieces.at(-1)!;
    p.to = solid.from.x + (i + 1) * cell;
    p.cells += cells;
  }
  return pieces;
}

/** The cells each bone starts from. A limb is a line; the trunk and head are a core that fills most of them. */
function seedsOf(solid: Solid, joints: Joints): Map<string, number[]> {
  const seeds = new Map<string, number[]>();
  const need = (name: string) => joints.at.get(name)!;
  const line = (name: string, a: Vector3, b: Vector3, from = 0, to = 1) => {
    const cells = seeds.get(name) ?? [];
    seeds.set(name, cells);
    const v = new Vector3();
    const n = Math.max(2, Math.ceil((a.distanceTo(b) / solid.cell) * 2));
    for (let i = 0; i <= n; i++) {
      v.lerpVectors(a, b, from + ((to - from) * i) / n);
      const cell = solid.index(v.x, v.y, v.z);
      if (solid.inside[cell]) cells.push(cell);
    }
    // A joint can lie outside a thin or bent part, so the bone starts from the nearest cell instead.
    if (!cells.length) cells.push(solid.nearest(v.lerpVectors(a, b, 0.5)));
  };
  const reach = Math.min(...SIDES.map((s) => Math.abs(need(`upperarm_${s}`).x - need("neck_01").x)));
  const core = (name: string, a: Vector3, b: Vector3, fill: number) => {
    line(name, a, b);
    const cells = seeds.get(name)!;
    const { nx, ny, nz, cell, from } = solid;
    for (let j = Math.floor((a.y - from.y) / cell); j < Math.min(ny, Math.floor((b.y - from.y) / cell)); j++) {
      const y = from.y + (j + 0.5) * cell;
      const x = a.x + ((b.x - a.x) * (y - a.y)) / Math.max(b.y - a.y, 1e-6);
      const piece = slice(solid, y).find((p) => p.from <= x && p.to >= x);
      if (!piece) continue;
      const half = Math.min(reach * 0.85, x - piece.from, piece.to - x) * fill;
      for (let i = Math.ceil((x - half - from.x) / cell); i <= Math.floor((x + half - from.x) / cell); i++) {
        const across = 1 - ((from.x + (i + 0.5) * cell - x) / Math.max(half, cell)) ** 2;
        let [near, far] = [nz, 0];
        for (let k = 0; k < nz; k++) if (solid.inside[i + nx * (j + ny * k)]) { near = Math.min(near, k); far = Math.max(far, k); }
        const deep = ((far - near) / 2) * fill * Math.sqrt(Math.max(across, 0));
        for (let k = Math.ceil((near + far) / 2 - deep); k <= (near + far) / 2 + deep; k++) if (solid.inside[i + nx * (j + ny * k)]) cells.push(i + nx * (j + ny * k));
      }
    }
  };
  core("pelvis", need("pelvis"), need("spine_01"), 0.6);
  core("spine_01", need("spine_01"), need("spine_02"), 0.6);
  core("spine_02", need("spine_02"), need("spine_03"), 0.6);
  core("spine_03", need("spine_03"), need("neck_01"), 0.6);
  line("neck_01", need("neck_01"), need("Head"));
  core("Head", need("Head"), need("Head").clone().lerp(joints.crown, 0.85), 0.6);
  for (const s of SIDES) {
    line("pelvis", need("pelvis"), need(`thigh_${s}`), 0, 0.7);
    line(`clavicle_${s}`, need(`clavicle_${s}`), need(`upperarm_${s}`), 0, 0.85);
    for (const [bone, next] of [["upperarm", "lowerarm"], ["lowerarm", "hand"], ["thigh", "calf"], ["calf", "foot"], ["foot", "ball"]] as const)
      line(`${bone}_${s}`, need(`${bone}_${s}`), need(`${next}_${s}`));
    line(`ball_${s}`, need(`ball_${s}`), joints.toe[s]);
    // The fingers share what their hand holds, so for now they are a part of it.
    const chains = joints.fingers[s].map((f) => [1, 2, 3].map((k) => need(`${f.name}_0${k}_${s}`)).concat(f.tip));
    for (const c of chains.length ? chains : [[need(`middle_01_${s}`), joints.fingertip[s]]]) [need(`hand_${s}`), ...c].forEach((p, i, all) => { if (i) line(`hand_${s}`, all[i - 1]!, p); });
  }
  return seeds;
}

/** Which part each cell belongs to: the one whose bones, as thick as the body is there, come nearest. */
function partsOf({ inside, nx, ny }: Solid, outside: Float32Array, seeds: ReadonlyMap<string, number[]>): Uint8Array {
  const part = new Uint8Array(inside.length);
  const far = new Float32Array(inside.length).fill(Infinity);
  const starts: { i: number; d: number; p: number }[] = [];
  let thick = 0;
  for (const [name, cells] of seeds) { const p = partOf(name); for (const i of cells) { starts.push({ i, d: -outside[i]!, p }); thick = Math.max(thick, outside[i]!); } }
  const lists: number[][] = [];
  const fine = 4;
  // Rounded as it is kept, or a cell could seem to get nearer for ever.
  const put = (i: number, long: number, p: number) => { const d = Math.fround(long); if (d >= far[i]!) return; far[i] = d; part[i] = p; (lists[Math.floor((d + thick) * fine)] ??= []).push(i); };
  for (const s of starts) put(s.i, s.d, s.p);
  const around: { by: number; cost: number }[] = [];
  for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (x || y || z) around.push({ by: x + nx * (y + ny * z), cost: Math.hypot(x, y, z) });
  for (let l = 0; l < lists.length; l++) for (let n = 0; n < (lists[l]?.length ?? 0); n++) {
    const i = lists[l]![n]!;
    if (Math.floor((far[i]! + thick) * fine) !== l) continue;
    for (const { by, cost } of around) if (inside[i + by]) put(i + by, far[i]! + cost, part[i]!);
  }
  return part;
}

/**
 * Marks which steps from cell to cell stay in the body. Where an arm rests on the hip or the legs touch,
 * the cells meet but the body does not, so a wall goes there. Cloth that hangs over both stays whole.
 * `mine` says which part each point of the skin belongs to.
 */
function wallsOf(solid: Solid, outside: Float32Array, joints: Joints, skin: Surface, part: Uint8Array, mine: Uint8Array): (from: number, to: number) => boolean {
  const { inside, cell, nx, ny } = solid;
  // 0 is a wall; a joint's own number lets its limb through; 255 is cloth that goes on across.
  const gate = new Uint8Array(inside.length);
  const need = (n: string) => joints.at.get(n)!;
  const v = new Vector3();
  const doors = [["Head", "neck_01", HEAD, 1.6] as const, ...SIDES.flatMap((s, n) => [[`upperarm_${s}`, `lowerarm_${s}`, 1 + n, 1.7], [`thigh_${s}`, `calf_${s}`, 3 + n, 2]] as const)];
  for (const [name, next, number, wide] of doors) {
    const at = need(name);
    const r = Math.max(outside[solid.index(...at.clone().lerp(need(next), 0.35).toArray())]! * cell * wide, cell * 3);
    const c = (i: number) => [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))] as const;
    const [lo, hi] = [c(solid.index(at.x - r, at.y - r, at.z - r)), c(solid.index(at.x + r, at.y + r, at.z + r))];
    for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
      const i = x + nx * (y + ny * z);
      if (inside[i] && solid.centre(i, v).distanceTo(at) < r) gate[i] = number;
    }
  }
  const bones = bonesOf(joints);
  const nearest = (p: number, to: Vector3) => nearestOn(bones[p]!, to).at;
  const [a, b, c, normal] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (let t = 0; t < skin.corners.length; t += 3) {
    const parts = [mine[skin.corners[t]!]!, mine[skin.corners[t + 1]!]!, mine[skin.corners[t + 2]!]!];
    const other = parts.find((p) => p !== parts[0]);
    if (other === undefined) continue;
    a.fromArray(skin.points, skin.corners[t]! * 3);
    b.fromArray(skin.points, skin.corners[t + 1]! * 3);
    c.fromArray(skin.points, skin.corners[t + 2]! * 3);
    normal.subVectors(b, a).cross(v.subVectors(c, a)).normalize();
    v.copy(a).add(b).add(c).divideScalar(3);
    const over = nearest(parts[0]!, v).sub(nearest(other, v)).normalize();
    // Skins that touch face each other across the wall. Cloth lies along the way across.
    if (Math.abs(normal.dot(over)) > 0.6) continue;
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) / cell));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const k = solid.index(a.x + ((b.x - a.x) * i + (c.x - a.x) * j) / n, a.y + ((b.y - a.y) * i + (c.y - a.y) * j) / n, a.z + ((b.z - a.z) * i + (c.z - a.z) * j) / n);
      if (!gate[k]) gate[k] = 255;
    }
  }
  return (i, k) => {
    const [p, q] = [part[i]!, part[k]!];
    if (p === q) return true;
    if (gate[i] === 255 && gate[k] === 255) return true;
    if (!gate[i] || !gate[k]) return false;
    const limb = p === TRUNK ? q : q === TRUNK ? p : 0;
    return limb > 0 && (gate[i] === limb || gate[k] === limb);
  };
}

/** The bones of each part as lines. */
function bonesOf({ at, crown, fingertip, toe }: Joints): readonly (readonly [Vector3, Vector3])[][] {
  const line = (...p: Vector3[]) => p.slice(1).map((b, i) => [p[i]!, b] as const);
  const need = (n: string) => at.get(n)!;
  return [
    line(need("pelvis"), need("spine_03"), need("neck_01"), need("Head")),
    ...SIDES.map((s) => line(need(`upperarm_${s}`), need(`lowerarm_${s}`), need(`hand_${s}`), fingertip[s])),
    ...SIDES.map((s) => line(need(`thigh_${s}`), need(`calf_${s}`), need(`foot_${s}`), toe[s])),
    line(need("Head"), crown),
  ];
}
function nearestOn(lines: readonly (readonly [Vector3, Vector3])[], to: Vector3): { at: Vector3; way: Vector3 } {
  let best = { at: new Vector3(), way: new Vector3() };
  let least = Infinity;
  for (const [a, b] of lines) {
    const way = b.clone().sub(a);
    const at = way.clone().multiplyScalar(Math.min(Math.max(to.clone().sub(a).dot(way) / Math.max(way.lengthSq(), 1e-12), 0), 1)).add(a);
    const d = at.distanceTo(to);
    if (d < least) { least = d; best = { at, way }; }
  }
  return best;
}

/**
 * Finds patches of skin that were taken for a part they only lie against, such as the side of a trouser
 * leg where a hand cuts into it. A limb goes all the way round its bones; such a patch lies on one side
 * of them and is an island in the skin of another part. Gives the part each point really belongs to.
 */
function sortPatches(skin: Surface, near: { from: Uint32Array; to: Uint32Array }, first: Uint8Array, joints: Joints): Uint8Array {
  const count = first.length;
  const part = first.slice();
  const bones = bonesOf(joints);
  const p = new Vector3();
  const area = new Float32Array(count);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let t = 0; t < skin.corners.length; t += 3) {
    a.fromArray(skin.points, skin.corners[t]! * 3);
    b.fromArray(skin.points, skin.corners[t + 1]! * 3).sub(a);
    c.fromArray(skin.points, skin.corners[t + 2]! * 3).sub(a);
    const s = b.cross(c).length();
    for (let k = 0; k < 3; k++) area[skin.corners[t + k]!]! += s;
  }
  for (let round = 0; round < 4; round++) {
    const isle = new Int32Array(count).fill(-1);
    const isles: { part: number; points: number[]; size: number }[] = [];
    for (let i = 0; i < count; i++) {
      if (isle[i]! >= 0) continue;
      const points = [i];
      isle[i] = isles.length;
      let size = 0;
      for (let n = 0; n < points.length; n++) {
        size += area[points[n]!]!;
        for (let e = near.from[points[n]!]!; e < near.from[points[n]! + 1]!; e++) { const k = near.to[e]!; if (isle[k]! < 0 && part[k] === part[i]) { isle[k] = isles.length; points.push(k); } }
      }
      isles.push({ part: part[i]!, points, size });
    }
    const change: { points: number[]; to: number }[] = [];
    for (const [n, own] of isles.entries()) {
      // How much of its rim touches each neighbour.
      const rim = new Map<number, number>();
      let whole = 0;
      for (const i of own.points) for (let e = near.from[i]!; e < near.from[i + 1]!; e++) {
        const k = near.to[e]!;
        if (isle[k] === n) continue;
        const long = Math.hypot(skin.points[i * 3]! - skin.points[k * 3]!, skin.points[i * 3 + 1]! - skin.points[k * 3 + 1]!, skin.points[i * 3 + 2]! - skin.points[k * 3 + 2]!);
        rim.set(isle[k]!, (rim.get(isle[k]!) ?? 0) + long);
        whole += long;
      }
      if (!whole) continue;
      const [most, share] = [...rim].reduce((x, y) => (y[1] > x[1] ? y : x));
      const other = isles[most]!;
      if (other.size < own.size) continue;
      // Cloth over the legs belongs to them, so a leg gives way only to the other leg or an arm.
      if ((own.part === 3 || own.part === 4) && other.part === TRUNK) continue;
      if ((own.part === TRUNK && share < whole * 0.7) || wraps(own.points.map((i) => p.fromArray(skin.points, i * 3).clone()), bones[own.part]!)) continue;
      change.push({ points: own.points, to: other.part });
    }
    if (!change.length) break;
    for (const { points, to } of change) for (const i of points) part[i] = to;
  }
  return part;
}

/** Whether points lie on all sides of the bones they are nearest to. */
function wraps(points: readonly Vector3[], bones: readonly (readonly [Vector3, Vector3])[]): boolean {
  const turns: number[] = [];
  const [u, w] = [new Vector3(), new Vector3()];
  for (const p of points) {
    const { at, way } = nearestOn(bones, p);
    way.normalize();
    u.set(Math.abs(way.x) < 0.8 ? 1 : 0, 0, Math.abs(way.x) < 0.8 ? 0 : 1).cross(way).normalize();
    w.crossVectors(way, u);
    const d = p.clone().sub(at);
    turns.push(Math.atan2(d.dot(w), d.dot(u)));
  }
  turns.sort((a, b) => a - b);
  const gap = turns.reduce((most, t, i) => Math.max(most, i ? t - turns[i - 1]! : t + 2 * Math.PI - turns.at(-1)!), 0);
  return gap < (150 * Math.PI) / 180;
}

/** Gives the marked points the hold of the skin around them, spread evenly from rim to rim. */
function fillFrom(near: { from: Uint32Array; to: Uint32Array }, stray: Uint8Array, grip: Float32Array, many: number): void {
  const known = Uint8Array.from(stray, (v) => (v ? 0 : 1));
  let edge: number[] = [];
  const order: number[] = [];
  const around = (i: number, of: Uint8Array | null) => { const l: number[] = []; for (let e = near.from[i]!; e < near.from[i + 1]!; e++) { const k = near.to[e]!; if (k !== i && (!of || of[k])) l.push(k); } return l; };
  for (let i = 0; i < stray.length; i++) if (stray[i] && around(i, known).length) edge.push(i);
  const blend = (i: number, from: readonly number[]) => { for (let b = 0; b < many; b++) { let sum = 0; for (const k of from) sum += grip[k * many + b]!; grip[i * many + b] = sum / from.length; } };
  while (edge.length) {
    const next: number[] = [];
    for (const i of edge) blend(i, around(i, known));
    for (const i of edge) { known[i] = 1; order.push(i); }
    for (const i of edge) for (const k of around(i, null)) if (!known[k] && !next.includes(k)) next.push(k);
    edge = next;
  }
  const all = order.map((i) => around(i, null));
  for (let round = 0; round < 60; round++) for (let n = 0; n < order.length; n++) { const k = round % 2 ? order.length - 1 - n : n; blend(order[k]!, all[k]!); }
}

/** How a hand's hold on a point is shared among its fingers. Gives pairs of a bone's name and a part of 1. */
function fingerShares(joints: Joints, s: Side): (p: Vector3, own: number) => [string, number][] {
  const fingers = joints.fingers[s];
  const whole = !fingers.length;
  const chains = (whole ? [{ name: "middle", joints: [1, 2, 3].map((k) => joints.at.get(`middle_0${k}_${s}`)!), tip: joints.fingertip[s], own: new Uint32Array() }] : fingers).map((f) => {
    const at = [1, 2, 3].map((k) => joints.at.get(`${f.name}_0${k}_${s}`)!);
    const line = [...at, f.tip];
    const ways = line.slice(1).map((p, i) => p.clone().sub(line[i]!));
    const long = ways.map((w) => w.length());
    ways.forEach((w) => w.normalize());
    // A joint bends across the plane halfway between the bones that meet there.
    const from = at[0]!.clone().sub(joints.at.get(`hand_${s}`)!).normalize();
    const planes = at.map((p, i) => ({ at: p, over: ways[i]!.clone().add(i ? ways[i - 1]! : from).normalize(), half: 0.42 * Math.min(long[i]!, i ? long[i - 1]! : Infinity) }));
    return { name: f.name, line, long, planes };
  });
  const v = new Vector3();
  const near = (p: Vector3, line: readonly Vector3[]) => {
    let d = Infinity;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const t = Math.min(Math.max(v.subVectors(p, a).dot(b.clone().sub(a)) / Math.max(a.distanceToSquared(b), 1e-12), 0), 1);
      d = Math.min(d, v.lerpVectors(a, b, t).distanceTo(p));
    }
    return d;
  };
  return (p, own) => {
    const parts = chains.map((c, i) => {
      if (own >= 0 && own !== i) return 0;
      const thick = 0.42 * Math.min(...c.long);
      return whole || own === i ? 1 : 1 - smooth(near(p, c.line) / thick / 1.6 - 0.5);
    });
    const sum = Math.max(1, parts.reduce((a, b) => a + b, 0));
    const out: [string, number][] = [];
    let left = 1;
    chains.forEach((c, i) => {
      if (!parts[i]) return;
      const [one, two, three] = c.planes.map(({ at, over, half }) => smooth((v.subVectors(p, at).dot(over) / half + 1) / 2)) as [number, number, number];
      const mine = (parts[i]! / sum) * one;
      left -= mine;
      out.push([`${c.name}_01_${s}`, mine * (1 - two)], [`${c.name}_02_${s}`, mine * two * (1 - three)], [`${c.name}_03_${s}`, mine * two * three]);
    });
    out.push([`hand_${s}`, left]);
    return out;
  };
}

/**
 * Works out which bones hold each point of the skin. A bone's hold falls with the way to it through the
 * body, so a hand beside a hip is not pulled by it. `names` gives the bones in the order of the skeleton.
 */
export async function bindSkin(skin: Surface, solid: Solid, joints: Joints, names: readonly string[], progress: (done: number) => Promise<void> | void = () => {}): Promise<Holds> {
  const seeds = seedsOf(solid, joints);
  const count = skin.points.length / 3;
  const bones = [...seeds.keys()];
  const many = bones.length;
  const p = skin.points;
  const pieces = piecesOf(skin);
  const inner = justInside(skin, solid, pieces);
  const near = neighbours(count, skin.corners);
  const outside = spread(Uint8Array.from(solid.inside, (v) => (v ? 0 : 1)), [solid.nx, solid.ny, solid.nz]);
  const part = partsOf(solid, outside, seeds);
  const seen = Uint8Array.from({ length: count }, (_, i) => part[solid.index(inner[i * 3]!, inner[i * 3 + 1]!, inner[i * 3 + 2]!)]!);
  const mine = sortPatches(skin, near, seen, joints);
  const through = wallsOf(solid, outside, joints, skin, part, mine);
  let grip = new Float32Array(count * many);
  await progress(0.1);
  for (const [b, name] of bones.entries()) {
    const way = solid.distances(seeds.get(name)!, through);
    for (let i = 0; i < count; i++) {
      const d = solid.blend(way, inner[i * 3]!, inner[i * 3 + 1]!, inner[i * 3 + 2]!, (k) => part[k] === mine[i]) + solid.cell;
      grip[i * many + b] = Number.isFinite(d) ? d ** -4 : 0;
    }
    await progress(0.1 + (0.75 * (b + 1)) / many);
  }
  const even = () => {
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let b = 0; b < many; b++) sum += grip[i * many + b]!;
      for (let b = 0; b < many; b++) grip[i * many + b]! /= sum || 1;
    }
  };
  even();
  fillFrom(near, Uint8Array.from(mine, (v, i) => Number(v !== seen[i])), grip, many);
  // Points close together share a little, which takes the steps of the cells out.
  for (let round = 0; round < 2; round++) {
    const next = grip.slice();
    for (let i = 0; i < count; i++) {
      let sum = 1;
      for (let e = near.from[i]!; e < near.from[i + 1]!; e++) {
        const k = near.to[e]!;
        if (k === i) continue;
        const share = 0.5 * Math.exp(-(((p[i * 3]! - p[k * 3]!) ** 2 + (p[i * 3 + 1]! - p[k * 3 + 1]!) ** 2 + (p[i * 3 + 2]! - p[k * 3 + 2]!) ** 2) / (4 * solid.cell ** 2)));
        if (share < 0.005) continue;
        sum += share;
        for (let w = 0; w < many; w++) next[i * many + w]! += share * grip[k * many + w]!;
      }
      for (let w = 0; w < many; w++) next[i * many + w]! /= sum;
    }
    grip = next;
  }
  stiffen(skin, pieces, grip, many);
  await progress(0.95);

  const place = new Map(names.map((n, i) => [n, i]));
  const hands = SIDES.map((s) => ({ b: bones.indexOf(`hand_${s}`), share: fingerShares(joints, s) }));
  const own = new Int8Array(count).fill(-1);
  for (const s of SIDES) joints.fingers[s].forEach((f, n) => { for (const i of f.own) own[i] = n; });
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  const at = bones.map((n) => place.get(n)!);
  const v = new Vector3();
  for (let i = 0; i < count; i++) {
    const all: [number, number][] = [];
    for (let b = 0; b < many; b++) {
      const w = grip[i * many + b]!;
      if (w < 0.004) continue;
      const hand = hands.find((h) => h.b === b);
      if (hand) for (const [name, part] of hand.share(v.fromArray(p, i * 3), own[i]!)) all.push([place.get(name)!, w * part]);
      else all.push([at[b]!, w]);
    }
    const top = all.sort((a, b) => b[1] - a[1]).slice(0, 4).filter(([, w], k) => !k || w > 0.02);
    const sum = top.reduce((n, [, w]) => n + w, 0);
    top.forEach(([b, w], k) => { index[i * 4 + k] = b; weight[i * 4 + k] = w / sum; });
  }
  await progress(1);
  return { index, weight };
}

/** The points of each piece of the surface that hangs together. */
function piecesOf(skin: Surface): number[][] {
  const count = skin.points.length / 3;
  const ties = tied(count, skin.corners);
  const pieces = new Map<number, number[]>();
  for (let i = 0; i < count; i++) { const l = pieces.get(ties.find(i)); if (l) l.push(i); else pieces.set(ties.find(i), [i]); }
  return [...pieces.values()];
}

/** Every point moved a cell inwards, so a point where two limbs touch looks into its own limb. */
function justInside(skin: Surface, solid: Solid, pieces: readonly number[][]): Float32Array {
  const { points: p, corners } = skin;
  const normals = new Float32Array(p.length);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let t = 0; t < corners.length; t += 3) {
    a.fromArray(p, corners[t]! * 3);
    b.fromArray(p, corners[t + 1]! * 3).sub(a);
    c.fromArray(p, corners[t + 2]! * 3).sub(a);
    b.cross(c);
    for (let k = 0; k < 3; k++) { const i = corners[t + k]! * 3; normals[i]! += b.x; normals[i + 1]! += b.y; normals[i + 2]! += b.z; }
  }
  const filled = (v: Vector3) => solid.inside[solid.index(v.x, v.y, v.z)]!;
  const out = Float32Array.from(p);
  for (const piece of pieces) {
    // Some files have their surfaces inside out, which shows in where the body is.
    let sign = 0;
    for (const i of piece) {
      a.fromArray(normals, i * 3).normalize().toArray(normals, i * 3);
      b.fromArray(p, i * 3);
      for (const far of [1.5, 3]) sign += filled(c.copy(b).addScaledVector(a, far * solid.cell)) - filled(c.copy(b).addScaledVector(a, -far * solid.cell));
    }
    const by = (sign > 0 ? 1 : -1) * solid.cell;
    for (const i of piece) if (filled(c.fromArray(p, i * 3).addScaledVector(a.fromArray(normals, i * 3), by))) c.toArray(out, i * 3);
  }
  return out;
}

/** Holds small loose pieces as one, so a button, an eye or a plate of armour does not bend. */
function stiffen(skin: Surface, pieces: readonly number[][], grip: Float32Array, many: number): void {
  if (pieces.length < 2) return;
  const tall = skin.points.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v) : m), 0);
  for (const piece of pieces) {
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = low.clone().negate();
    const v = new Vector3();
    const mean = new Float32Array(many);
    for (const i of piece) { low.min(v.fromArray(skin.points, i * 3)); high.max(v); for (let b = 0; b < many; b++) mean[b]! += grip[i * many + b]! / piece.length; }
    const best = mean.indexOf(Math.max(...mean));
    const one = mean[best]! > 0.8;
    if (!one && high.distanceTo(low) > tall * 0.05) continue;
    for (const i of piece) for (let b = 0; b < many; b++) grip[i * many + b] = one ? Number(b === best) : mean[b]!;
  }
}
