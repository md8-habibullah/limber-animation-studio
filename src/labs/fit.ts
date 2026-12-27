import { Vector3 } from "three";
import type { Solid } from "./solid";

/*
 * Finds the joints of a body by fitting a simple figure into it. The figure's bones are pulled to the
 * middle lines of the shape and the middle lines to its bones, while human proportions keep it from
 * drifting where hair, clothes or a hat hide the body. One of its settings runs from grown-up to
 * cartoon proportions, so big heads and short legs are found as well.
 */

/** Points of the figure on its left side. The right side has its own copy. */
const LIMB = ["shoulder", "elbow", "wrist", "tip", "hip", "knee", "ankle", "toe"] as const;
type LimbPoint = (typeof LIMB)[number];
export type FitPoint = "pelvis" | "neck" | "head" | "crown" | `${LimbPoint}_${"l" | "r"}`;
export interface Fit {
  readonly at: Readonly<Record<FitPoint, Vector3>>;
  /** Lower is better. Around 1 or less is a body that was understood. */
  readonly cost: number;
  /** From 0 for grown-up proportions to 1 for a cartoon's. */
  readonly style: number;
  /** How far other answers that are nearly as good put each point, as a part of the height. */
  readonly doubt: Readonly<Partial<Record<FitPoint, number>>>;
}

/** The exact distance from every cell to the nearest marked one, in cells. Finding a body calls this dozens of times, so it is written to be fast. */
export function spread(marked: Uint8Array, [nx, ny, nz]: readonly [number, number, number]): Float32Array {
  // Whole numbers all the way: the square of a distance in cells is one.
  const FAR = 1 << 28;
  const own = new Int32Array(marked.length);
  // Along x the nearest marked cell is found by going there and back.
  for (let from = 0; from < own.length; from += nx) {
    let d = FAR;
    for (let i = from; i < from + nx; i++) { d = marked[i] ? 0 : d + 1; own[i] = d; }
    d = FAR;
    for (let i = from + nx - 1; i >= from; i--) { d = marked[i] ? 0 : d + 1; const w = Math.min(d, own[i]!); own[i] = w < nx ? w * w : FAR; }
  }
  // Along y and z each cell starts a curve that rises on both sides, and the lowest curve counts.
  const most = Math.max(ny, nz);
  const [height, curve, begins] = [new Int32Array(most), new Int32Array(most), new Int32Array(most + 1)];
  const line = (start: number, step: number, n: number) => {
    let k = -1;
    let some = 0;
    for (let q = 0, at = start; q < n; q++, at += step) {
      const h = own[at]!;
      height[q] = h;
      some |= h;
      if (h >= FAR) continue;
      let first = 0;
      for (; k >= 0; k--) {
        const p = curve[k]!;
        // The first cell where this curve is lower than the last one that was kept.
        first = Math.floor((h - height[p]! + q * q - p * p) / (2 * (q - p))) + 1;
        if (first > begins[k]!) break;
      }
      if (k < 0) first = 0;
      if (first >= n) continue;
      curve[++k] = q;
      begins[k] = first;
    }
    if (k < 0 || !some) return;
    begins[k + 1] = n;
    for (let c = 0; c <= k; c++) {
      const p = curve[c]!;
      const h = height[p]!;
      for (let q = begins[c]!, at = start + q * step; q < begins[c + 1]!; q++, at += step) own[at] = (q - p) * (q - p) + h;
    }
  };
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) line(i + nx * ny * k, nx, ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) line(i + nx * j, nx * ny, nz);
  const out = new Float32Array(own.length);
  for (let i = 0; i < out.length; i++) if (own[i]) out[i] = own[i]! < FAR ? Math.sqrt(own[i]!) : 1e5;
  return out;
}

/** What the fit looks at: the middle lines of a body, and how far every place is from them and from the body. */
export class Middle {
  /** Points on the middle lines: x, y, z and the body's half thickness there, four numbers each. */
  readonly points: Float32Array;
  /** Fewer of them, for a quick first look. */
  readonly few: Float32Array;
  /** Where the space between the legs ends, or 0 when there is none, as under a long skirt. */
  readonly crotch: number;
  /** The height of the narrowest place between a wide head and wide shoulders, or 0 when hair or clothes hide it. */
  readonly narrow: number;
  /** Distances in metres, for every cell. */
  readonly toMiddle: Float32Array;
  readonly outside: Float32Array;
  readonly inside: Float32Array;
  readonly tall: number;

  constructor(readonly solid: Solid) {
    const { inside, nx, ny, nz, cell } = solid;
    const size = [nx, ny, nz] as const;
    this.tall = (ny - 3) * cell;
    this.outside = spread(inside, size);
    this.inside = spread(inside.map((x) => (x ? 0 : 1)), size);
    const deep = this.inside;
    const steps = [1, nx, nx * ny];
    const ridge = new Uint8Array(inside.length);
    const g = [0, 0, 0];
    for (let i = 0; i < inside.length; i++) {
      const d = deep[i]!;
      if (d < 1.5) continue;
      let slope = 0;
      for (let k = 0; k < 3; k++) { g[k] = (deep[i + steps[k]!]! - deep[i - steps[k]!]!) / 2; slope += g[k]! ** 2; }
      if (slope > 0.3) {
        // Away from the skin the depth grows with every step, until the middle is reached.
        const go = Math.max(1.5, d * 0.4) / Math.sqrt(slope);
        const [x, y, z] = [(i % nx) + g[0]! * go, (Math.floor(i / nx) % ny) + g[1]! * go, Math.floor(i / (nx * ny)) + g[2]! * go];
        const [px, py, pz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
        let next = 0;
        for (let c = 0; c < 8; c++) next += deep[px + (c & 1) + nx * (py + ((c >> 1) & 1) + ny * (pz + (c >> 2)))]! * Math.abs(1 - (c & 1) - (x - px)) * Math.abs(1 - ((c >> 1) & 1) - (y - py)) * Math.abs(1 - (c >> 2) - (z - pz));
        if (next - d > 0.65 * Math.max(1.5, d * 0.4)) continue;
      }
      ridge[i] = 1;
    }
    this.toMiddle = spread(ridge, size);
    this.points = this.thin(ridge, 420);
    this.few = this.thin(ridge, 170);
    this.crotch = this.findCrotch();
    this.narrow = this.findNeck();
    for (const a of [this.toMiddle, this.outside, this.inside]) for (let i = 0; i < a.length; i++) a[i]! *= cell;
  }

  /** One point for each block of marked cells, with blocks as large as it takes to have no more than `most`. */
  private thin(ridge: Uint8Array, most: number): Float32Array {
    const { nx, ny, cell } = this.solid;
    const v = new Vector3();
    const cells: number[] = [];
    for (let i = 0; i < ridge.length; i++) if (ridge[i]) cells.push(i);
    for (let block = Math.max(1, (this.tall * 0.018) / cell); ; block *= 1.2) {
      const found = new Map<number, [number, number, number, number, number]>();
      for (const i of cells) {
        const key = Math.floor((i % nx) / block) + 1024 * (Math.floor((Math.floor(i / nx) % ny) / block) + 1024 * Math.floor(Math.floor(i / (nx * ny)) / block));
        const p = found.get(key) ?? [0, 0, 0, 0, 0];
        this.solid.centre(i, v);
        found.set(key, [p[0] + v.x, p[1] + v.y, p[2] + v.z, p[3] + this.inside[i]! * cell, p[4] + 1]);
      }
      if (found.size <= most) return Float32Array.from([...found.values()].flatMap(([x, y, z, r, n]) => [x / n, y / n, z / n, r / n]));
    }
  }

  /** The column of cells in the middle of the body from side to side. */
  private middleColumn(): number {
    const { inside, nx } = this.solid;
    let [sum, count] = [0, 0];
    for (let i = 0; i < inside.length; i++) if (inside[i]) { sum += i % nx; count++; }
    return Math.round(sum / Math.max(count, 1));
  }

  private findNeck(): number {
    const { inside, nx, ny, nz, cell, from } = this.solid;
    const mid = this.middleColumn();
    // How large the body is in each level slice, counting only what hangs together with its middle.
    const size = new Float32Array(ny);
    const seen = new Uint8Array(nx * nz);
    for (let j = Math.floor(ny * 0.5); j < ny; j++) {
      seen.fill(0);
      const queue: number[] = [];
      for (let i = mid - 1; i <= mid + 1; i++) for (let k = 0; k < nz; k++) if (inside[i + nx * (j + ny * k)]) { seen[i + nx * k] = 1; queue.push(i + nx * k); }
      for (let n = 0; n < queue.length; n++) for (const next of [queue[n]! - 1, queue[n]! + 1, queue[n]! - nx, queue[n]! + nx]) {
        const [i, k] = [next % nx, Math.floor(next / nx)];
        if (k >= 0 && k < nz && !seen[next] && inside[i + nx * (j + ny * k)]) { seen[next] = 1; queue.push(next); }
      }
      size[j] = queue.length;
    }
    let best = 0;
    let least = Infinity;
    for (let j = Math.floor(ny * 0.55); j < ny * 0.93; j++) {
      const reach = Math.round(ny * 0.13);
      const [below, above] = [Math.max(...size.subarray(Math.max(0, j - reach), j)), Math.max(...size.subarray(j + 1, j + 1 + reach))];
      if (size[j]! > 4 && size[j]! < 0.5 * Math.min(below, above) && size[j]! < least) { least = size[j]!; best = j; }
    }
    if (!best) return 0;
    // The middle of the whole narrow stretch.
    let [a, b] = [best, best];
    while (size[a - 1]! < least * 1.25) a--;
    while (size[b + 1]! < least * 1.25 && b < ny - 2) b++;
    return from.y + ((a + b + 1) / 2) * cell;
  }

  private findCrotch(): number {
    const { inside, nx, ny, nz, cell, from } = this.solid;
    const mid = this.middleColumn();
    let best = 0;
    for (let i = mid - 2; i <= mid + 2; i++) for (let j = 2; j < ny * 0.7; j++) {
      let clear = true;
      for (let k = 0; k < nz && clear; k++) clear = !inside[i + nx * (j + ny * k)];
      if (!clear && j > ny * 0.1) break;
      if (clear) best = Math.max(best, j);
    }
    return best ? from.y + best * cell : 0;
  }

  /** Reads one of the distances between cells. Outside the grid it grows with the way back to it. */
  read(from: Float32Array, x: number, y: number, z: number): number {
    const { nx, ny, nz, cell } = this.solid;
    const o = this.solid.from;
    const clamp = (v: number, n: number) => Math.min(Math.max(v, 0), n - 1.001);
    const [gx, gy, gz] = [(x - o.x) / cell - 0.5, (y - o.y) / cell - 0.5, (z - o.z) / cell - 0.5];
    const [cx, cy, cz] = [clamp(gx, nx), clamp(gy, ny), clamp(gz, nz)];
    const [i, j, k] = [Math.floor(cx), Math.floor(cy), Math.floor(cz)];
    const [a, b, c] = [cx - i, cy - j, cz - k];
    const at = i + nx * (j + ny * k);
    const [sy, sz] = [nx, nx * ny];
    const mix = (n: number) => from[n]! * (1 - a) + from[n + 1]! * a;
    const near = (mix(at) * (1 - b) + mix(at + sy) * b) * (1 - c) + (mix(at + sz) * (1 - b) + mix(at + sy + sz) * b) * c;
    return near + (Math.abs(gx - cx) + Math.abs(gy - cy) + Math.abs(gz - cz)) * cell;
  }
}

/** Heights and lengths as parts of the body's height, for a grown person and for a cartoon, and how much they vary. */
const SHAPE = {
  hipY: [0.525, 0.235, 0.035], hipX: [0.05, 0.077, 0.012], thigh: [0.225, 0.104, 0.02], shin: [0.235, 0.075, 0.02], ankleY: [0.058, 0.066, 0.012],
  shoulderY: [0.79, 0.5, 0.025], shoulderX: [0.09, 0.097, 0.018], upper: [0.148, 0.111, 0.016], fore: [0.142, 0.119, 0.016], hand: [0.1, 0.09, 0.02],
  headY: [0.865, 0.57, 0.022], neckY: [0.82, 0.53, 0.02], foot: [0.12, 0.12, 0.03],
} as const;

/** Where the numbers of the figure are kept: the middle line, then the left limbs, then the right ones. */
const PELVIS = 0;
const NECK = 3;
const HEAD = 6;
const CROWN = 9;
const LEFT = 12;
const RIGHT = LEFT + LIMB.length * 3;
const POINTS = RIGHT + LIMB.length * 3;
/** A place straight under the hips. Trousers and skirts fill it, which must not pull the hips down. */
const SEAT = POINTS;
const limb = (p: LimbPoint, side: number) => (side ? RIGHT : LEFT) + LIMB.indexOf(p) * 3;

/** From, to, the room the body has around the bone as a part of its height, and how closely it follows the middle lines. */
const BONES: readonly (readonly [a: number, b: number, room: number, follow: number])[] = [
  [PELVIS, SEAT, 0.05, 0], [PELVIS, NECK, 0.05, 1], [NECK, HEAD, 0.02, 0.6], [HEAD, CROWN, 0.05, 0.4],
  ...[0, 1].flatMap((s) => {
    const p = (n: LimbPoint) => limb(n, s);
    return [
      [NECK, p("shoulder"), 0.03, 0], [p("shoulder"), p("elbow"), 0, 1], [p("elbow"), p("wrist"), 0, 1.3], [p("wrist"), p("tip"), 0.012, 0.7],
      [PELVIS, p("hip"), 0.03, 0], [p("hip"), p("knee"), 0.01, 1], [p("knee"), p("ankle"), 0, 1.3], [p("ankle"), p("toe"), 0.012, 0.5],
    ] as const;
  }),
];
const SAMPLES = 5;

interface Start { readonly drop: number; readonly style: number }

class Fitter {
  private many = 0;
  private cloud!: Float32Array;
  /** How far off a middle line may be before it is taken for hair or clothes instead of the body. */
  loose = 0.1;

  constructor(private readonly body: Middle, private readonly twins: boolean) {
    this.look(body.points);
  }
  look(cloud: Float32Array): void {
    this.cloud = cloud;
    this.many = cloud.length / 4;
  }

  /** The numbers being fitted: with `twins` the middle plane, middle line and left limbs, otherwise every point. Then the size and the style. */
  get size(): number { return this.twins ? 1 + 8 + LIMB.length * 3 + 2 : POINTS + 2; }

  start({ drop, style }: Start): Float64Array {
    const t = this.body.tall;
    const s = (k: keyof typeof SHAPE) => (SHAPE[k][0] * (1 - style) + SHAPE[k][1] * style) * t;
    const p = this.cloud;
    let [x, z] = [0, 0];
    for (let i = 0; i < this.many; i++) { x += p[i * 4]! / this.many; z += p[i * 4 + 2]! / this.many; }
    const at = (px: number, py: number, pz = z) => [px, py, pz];
    const [c, d] = [Math.cos((drop * Math.PI) / 180), -Math.sin((drop * Math.PI) / 180)];
    const [sx, sy] = [s("shoulderX"), s("shoulderY")];
    const arm = (l: number) => at(sx + c * l, sy + d * l);
    const limbs = [at(sx, sy), arm(s("upper")), arm(s("upper") + s("fore")), arm(s("upper") + s("fore") + s("hand")),
      at(s("hipX"), s("hipY")), at(s("hipX") * 1.1, s("ankleY") + s("shin")), at(s("hipX") * 1.2, s("ankleY")), at(s("hipX") * 1.3, s("ankleY") * 0.3, z + s("foot"))];
    return Float64Array.from([x, s("hipY"), z, s("neckY"), z, s("headY"), z, t * 0.97, z, ...limbs.flat(), 1, style]);
  }

  /** Every point of the figure from the numbers being fitted. */
  points(p: Float64Array, out: Float64Array): void {
    if (!this.twins) { out.set(p.subarray(0, POINTS)); return; }
    const x = p[0]!;
    for (let k = 0; k < 4; k++) { out[k * 3] = x; out[k * 3 + 1] = p[1 + k * 2]!; out[k * 3 + 2] = p[2 + k * 2]!; }
    for (let k = 0; k < LIMB.length; k++) {
      const [a, b, c] = [p[9 + k * 3]!, p[10 + k * 3]!, p[11 + k * 3]!];
      out[LEFT + k * 3] = x + a; out[LEFT + k * 3 + 1] = b; out[LEFT + k * 3 + 2] = c;
      out[RIGHT + k * 3] = x - a; out[RIGHT + k * 3 + 1] = b; out[RIGHT + k * 3 + 2] = c;
    }
  }
  /** Both sides on their own, from a fit that kept them the same. */
  apart(p: Float64Array): Float64Array {
    const out = new Float64Array(POINTS + 2);
    this.points(p, out);
    out[POINTS] = p.at(-2)!;
    out[POINTS + 1] = p.at(-1)!;
    return out;
  }

  private readonly at = new Float64Array(POINTS + 3);
  private readonly line = new Float64Array(BONES.length * 8);
  /** How far off everything is, each part measured in how much it may be off. Gives back how many numbers it wrote. */
  off(p: Float64Array, into: Float64Array): number {
    let n = 0;
    const push = (v: number) => { into[n++] = v; };
    const { body, at, many } = this;
    this.points(p, at);
    const t = body.tall;
    [at[SEAT], at[SEAT + 1], at[SEAT + 2]] = [at[PELVIS]!, at[PELVIS + 1]! - 0.1 * t, at[PELVIS + 2]!];
    const [size, style] = [p.at(-2)!, p.at(-1)!];
    const { cloud } = this;
    const pull = 1 / Math.sqrt(many / 120);
    const loose = this.loose * t;
    const { line } = this;
    for (let b = 0; b < BONES.length; b++) {
      const [from, to, room] = BONES[b]!;
      let long = 0;
      for (let k = 0; k < 3; k++) { const d = at[to + k]! - at[from + k]!; line[b * 8 + k] = at[from + k]!; line[b * 8 + 3 + k] = d; long += d * d; }
      line[b * 8 + 6] = long > 0 ? 1 / long : 0;
      line[b * 8 + 7] = room * t;
    }
    for (let i = 0; i < many; i++) {
      const x = cloud[i * 4]!;
      const y = cloud[i * 4 + 1]!;
      const z = cloud[i * 4 + 2]!;
      let best = 1e9;
      for (let b = 0; b < line.length; b += 8) {
        const px = x - line[b]!;
        const py = y - line[b + 1]!;
        const pz = z - line[b + 2]!;
        const dx = line[b + 3]!;
        const dy = line[b + 4]!;
        const dz = line[b + 5]!;
        let u = (px * dx + py * dy + pz * dz) * line[b + 6]!;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        const d = (px - dx * u) * (px - dx * u) + (py - dy * u) * (py - dy * u) + (pz - dz * u) * (pz - dz * u);
        const reach = best + line[b + 7]!;
        if (d < reach * reach) { best = Math.sqrt(d) - line[b + 7]!; if (best <= 0) { best = 0; break; } }
      }
      // Past the loose distance a point stops pulling harder.
      into[n++] = (pull * best) / Math.sqrt(1 + (best / loose) * (best / loose)) / (0.02 * t);
    }
    for (const [a, b, , follow] of BONES) if (b !== SEAT) for (let k = 0; k < SAMPLES; k++) {
      const u = (k + 0.5) / SAMPLES;
      const [x, y, z] = [at[a]! + (at[b]! - at[a]!) * u, at[a + 1]! + (at[b + 1]! - at[a + 1]!) * u, at[a + 2]! + (at[b + 2]! - at[a + 2]!) * u];
      push(body.read(body.outside, x, y, z) / (0.008 * t));
      if (follow) { const m = body.read(body.toMiddle, x, y, z); push((follow * 0.5 * (m / Math.sqrt(1 + (m / loose) ** 2))) / (0.012 * t)); }
    }

    // Human proportions.
    const want = (k: keyof typeof SHAPE, v: number, w = 1) => { const [a, b, by] = SHAPE[k]; push((w * (v / (t * size) - (a * (1 - style) + b * style))) / by); };
    const far = (a: number, b: number) => Math.hypot(at[a]! - at[b]!, at[a + 1]! - at[b + 1]!, at[a + 2]! - at[b + 2]!);
    const soft = (v: number, by: number) => push(v / (by * t));
    want("neckY", at[NECK + 1]!, 0.5);
    want("headY", at[HEAD + 1]!, 0.5);
    soft(at[NECK + 1]! - (at[limb("shoulder", 0) + 1]! + at[limb("shoulder", 1) + 1]!) / 2 - 0.03 * t * size, 0.012);
    soft(at[HEAD + 1]! - at[NECK + 1]! - 0.045 * t * size, 0.012);
    if (body.crotch) {
      // The hips sit a little above the crotch. Baggy clothes lower it, so far above counts for less.
      const above = (at[PELVIS + 1]! - body.crotch) / t - 0.062;
      push(above > 0 ? above / Math.sqrt(1 + (above / 0.02) ** 2) / 0.015 : above / 0.012);
    }
    // The narrowest place of the neck lies halfway up it.
    const off = body.narrow ? ((at[NECK + 1]! + at[HEAD + 1]!) / 2 - body.narrow) / t : 0;
    push(off / Math.sqrt(1 + (off / 0.05) ** 2) / 0.008);
    soft(at[PELVIS + 1]! - (at[limb("hip", 0) + 1]! + at[limb("hip", 1) + 1]!) / 2, 0.004);
    soft(at[CROWN + 1]! - t * size * 0.97, 0.03);
    soft(at[CROWN]! - at[HEAD]!, 0.02); soft(at[CROWN + 2]! - at[HEAD + 2]!, 0.03);
    soft(at[HEAD]! - at[NECK]!, 0.02); soft(at[HEAD + 2]! - at[NECK + 2]! - 0.012 * t, 0.02);
    soft(at[NECK]! - at[PELVIS]!, 0.03); soft(at[NECK + 2]! - at[PELVIS + 2]!, 0.03);
    push((size - 1) / 0.06); push(Math.min(style, 0) / 0.05); push(Math.max(style - 1, 0) / 0.05); push((style * (1 - style)) / 0.08);
    for (const s of [0, 1]) {
      const w = Math.SQRT1_2;
      const sign = s ? -1 : 1;
      const q = (n: LimbPoint) => limb(n, s);
      want("hipY", at[q("hip") + 1]!, w); want("hipX", (at[q("hip")]! - at[PELVIS]!) * sign, w);
      want("thigh", far(q("hip"), q("knee")), w); want("shin", far(q("knee"), q("ankle")), w); want("ankleY", at[q("ankle") + 1]!, w);
      want("shoulderY", at[q("shoulder") + 1]!, w); want("shoulderX", (at[q("shoulder")]! - at[NECK]!) * sign, w);
      want("upper", far(q("shoulder"), q("elbow")), w); want("fore", far(q("elbow"), q("wrist")), w); want("hand", far(q("wrist"), q("tip")), w);
      want("foot", far(q("ankle"), q("toe")), w);
      soft(w * (at[q("hip") + 2]! - at[PELVIS + 2]!), 0.01); soft(w * (at[q("shoulder") + 2]! - at[NECK + 2]!), 0.02);
      soft(w * (at[q("toe") + 1]! - 0.012 * t), 0.012);
      // Feet point more or less forward, and arms and hands go on in the way they came.
      soft(w * (at[q("toe")]! - at[q("ankle")]!), 0.05); soft(w * Math.min(at[q("toe") + 2]! - at[q("ankle") + 2]!, 0), 0.02);
      // Hair and hats beside the head look like raised arms, which a model to be rigged hardly ever has.
      const rise = (a: number, b: number) => soft(w * Math.max(at[b + 1]! - at[a + 1]! - 0.03 * t, 0), 0.012);
      rise(q("shoulder"), q("elbow")); rise(q("elbow"), q("wrist"));
      for (const k of [0, 1, 2]) {
        const arm = (at[q("wrist") + k]! - at[q("elbow") + k]!) / Math.max(far(q("elbow"), q("wrist")), 1e-6);
        const up = (at[q("elbow") + k]! - at[q("shoulder") + k]!) / Math.max(far(q("shoulder"), q("elbow")), 1e-6);
        const hand = (at[q("tip") + k]! - at[q("wrist") + k]!) / Math.max(far(q("wrist"), q("tip")), 1e-6);
        const leg = (at[q("knee") + k]! - at[q("hip") + k]!) / Math.max(far(q("hip"), q("knee")), 1e-6);
        const low = (at[q("ankle") + k]! - at[q("knee") + k]!) / Math.max(far(q("knee"), q("ankle")), 1e-6);
        push((w * (arm - up)) / 0.4); push((w * (hand - arm)) / 0.35); push((w * (low - leg)) / 0.3);
      }
    }
    if (!this.twins) {
      // The two sides stay near each other, though one may be posed otherwise.
      for (const n of LIMB) { const [a, b] = [limb(n, 0), limb(n, 1)]; const x = at[a]! - at[PELVIS]! + at[b]! - at[PELVIS]!; for (const d of [x, at[a + 1]! - at[b + 1]!, at[a + 2]! - at[b + 2]!]) soft(d / Math.sqrt(1 + (d / (0.05 * t)) ** 2), 0.04); }
    }
    return n;
  }

  /** Levenberg and Marquardt's way of making the squares of all the offs as small as they get. */
  settle(p: Float64Array, rounds: number): { p: Float64Array; cost: number } {
    const n = p.length;
    let now = Float64Array.from(p);
    let r = new Float64Array(this.many + 400);
    let moved = new Float64Array(this.many + 400);
    const many = this.off(now, r);
    const squares = (v: Float64Array) => { let sum = 0; for (let i = 0; i < many; i++) sum += v[i]! * v[i]!; return sum; };
    let cost = squares(r);
    let damp = 1e-2;
    const t = this.body.tall;
    const lean = Array.from({ length: n }, () => new Float64Array(many));
    const square = new Float64Array(n * n);
    const slope = new Float64Array(n);
    for (let round = 0; round < rounds; round++) {
      for (let k = 0; k < n; k++) {
        const step = k < n - 2 ? 0.002 * t : 0.004;
        const was = now[k]!;
        now[k] = was + step;
        this.off(now, moved);
        now[k] = was;
        const col = lean[k]!;
        for (let i = 0; i < many; i++) col[i] = (moved[i]! - r[i]!) / step;
      }
      for (let a = 0; a < n; a++) {
        const ca = lean[a]!;
        let g = 0;
        for (let i = 0; i < many; i++) g += ca[i]! * r[i]!;
        slope[a] = g;
        for (let b = 0; b <= a; b++) {
          const cb = lean[b]!;
          let sum = 0;
          for (let i = 0; i < many; i++) sum += ca[i]! * cb[i]!;
          square[a * n + b] = square[b * n + a] = sum;
        }
      }
      let better = false;
      for (let tries = 0; tries < 6; tries++) {
        const step = solve(square, slope, damp, n);
        if (step) {
          const next = now.map((v, i) => v - step[i]!);
          this.off(next, moved);
          const c = squares(moved);
          if (c < cost) {
            better = cost - c > cost * 1e-3;
            [now, cost] = [next, c];
            [r, moved] = [moved, r];
            damp = Math.max(damp / 4, 1e-6);
            break;
          }
        }
        damp *= 5;
      }
      if (!better) break;
    }
    return { p: now, cost };
  }
}

/** Solves for a step by Cholesky's way. Gives null when the numbers do not allow one. */
function solve(square: Float64Array, slope: Float64Array, damp: number, n: number): Float64Array | null {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let sum = square[i * n + j]! + (i === j ? damp * (square[i * n + i]! + 1e-9) : 0);
    for (let k = 0; k < j; k++) sum -= l[i * n + k]! * l[j * n + k]!;
    if (i === j) { if (sum <= 0) return null; l[i * n + i] = Math.sqrt(sum); } else l[i * n + j] = sum / l[j * n + j]!;
  }
  const x = Float64Array.from(slope);
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i]! -= l[i * n + k]! * x[k]!; x[i]! /= l[i * n + i]!; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i]! -= l[k * n + i]! * x[k]!; x[i]! /= l[i * n + i]!; }
  return x;
}

const STARTS: readonly Start[] = [5, 40, 65, 82].flatMap((drop) => [0, 1].map((style) => ({ drop, style })));

const figure = (p: Float64Array, cost: number): Fit => {
  const v = (i: number) => new Vector3(p[i], p[i + 1], p[i + 2]);
  return {
    at: Object.fromEntries([["pelvis", v(PELVIS)], ["neck", v(NECK)], ["head", v(HEAD)], ["crown", v(CROWN)], ...[0, 1].flatMap((s) => LIMB.map((n) => [`${n}_${s ? "r" : "l"}`, v(limb(n, s))] as const))]) as unknown as Fit["at"],
    cost: cost / 200, style: p[POINTS + 1]!, doubt: {},
  };
};

/** A quick first look, good enough to tell whether a body stands the right way up. */
export function glanceAt(body: Middle): Fit {
  const twins = new Fitter(body, true);
  twins.look(body.few);
  twins.loose = 0.12;
  const best = STARTS.filter((s) => s.drop !== 40).map((s) => twins.settle(twins.start(s), 5)).sort((a, b) => a.cost - b.cost)[0]!;
  return figure(twins.apart(best.p), best.cost);
}

/** Fits the figure into a body that stands on the floor facing +Z. */
export function fitBody(body: Middle): Fit {
  const twins = new Fitter(body, true);
  // Rough first: every start gets a few rounds with far-reaching pulls, and the best ones go on.
  twins.loose = 0.2;
  twins.look(body.few);
  const rough = STARTS.map((s) => ({ s, ...twins.settle(twins.start(s), 6) })).sort((a, b) => a.cost - b.cost);
  // Hats and hair can hide which kind of body it is at first, so the best two of each kind go on.
  const chosen = [0, 1].flatMap((style) => rough.filter((r) => r.s.style === style).slice(0, 2));
  twins.loose = 0.06;
  twins.look(body.points);
  const done = chosen.map(({ p }) => twins.settle(p, 25)).sort((a, b) => a.cost - b.cost);
  const free = new Fitter(body, false);
  free.loose = 0.06;
  const { p, cost } = free.settle(twins.apart(done[0]!.p), 12);
  const out = figure(p, cost);
  // Where two good answers differ, a person had better look.
  const doubt: Partial<Record<FitPoint, number>> = {};
  for (const other of done.slice(1)) {
    const near = Math.exp(-6 * (other.cost / done[0]!.cost - 1));
    const its = figure(twins.apart(other.p), other.cost);
    for (const [n, v] of Object.entries(its.at) as [FitPoint, Vector3][]) doubt[n] = Math.max(doubt[n] ?? 0, (near * v.distanceTo(out.at[n])) / body.tall);
  }
  return { ...out, doubt };
}
