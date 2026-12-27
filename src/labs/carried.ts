import { numberRows, sprinkle, Ties, tied } from "./points";

const SAMPLES = 12_000;
/** Cells along the longest side of a model. Two places are alike when they are a cell or two apart. */
const CELLS = 46;
const SIDE = CELLS + 6;

/** Cells near any of the chosen samples. */
class Around {
  private readonly near = new Uint8Array(SIDE ** 3);
  constructor(at: Float32Array, private readonly low: readonly number[], private readonly cell: number, use: (sample: number) => boolean) {
    for (let i = 0; i < at.length / 3; i++) if (use(i)) this.each(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!, (c) => { this.near[c] = 1; });
  }
  private place(v: number, k: number): number { return Math.floor((v - this.low[k]!) / this.cell) + 3; }
  each(x: number, y: number, z: number, f: (cell: number) => void): void {
    const [i, j, k] = [this.place(x, 0), this.place(y, 1), this.place(z, 2)];
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (i + a >= 0 && j + b >= 0 && k + c >= 0 && i + a < SIDE && j + b < SIDE && k + c < SIDE) f(i + a + SIDE * (j + b + SIDE * (k + c)));
  }
  has(x: number, y: number, z: number): boolean {
    const [i, j, k] = [this.place(x, 0), this.place(y, 1), this.place(z, 2)];
    return i >= 0 && j >= 0 && k >= 0 && i < SIDE && j < SIDE && k < SIDE && this.near[i + SIDE * (j + SIDE * k)] === 1;
  }
}

/**
 * Finds the things a body carries, such as a sword or a book. A body is the same on both sides, so a
 * piece that has no twin on the other side and sticks out is not part of it. Gives each triangle the
 * number of the thing it belongs to, with 0 for the body, or null when nothing is carried or when the
 * two sides are too different to tell.
 */
export function carriedIn(places: Float32Array, corners: Uint32Array): Uint16Array | null {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let i = 0; i < places.length; i++) { low[i % 3] = Math.min(low[i % 3]!, places[i]!); high[i % 3] = Math.max(high[i % 3]!, places[i]!); }
  const size = Math.max(...high.map((h, k) => h - low[k]!));
  if (!(size > 0)) return null;
  const { of, count } = numberRows(places, 3, 5000 / size);
  const ties = tied(count, corners.map((c) => of[c]!));
  const { at, on } = sprinkle(places, corners, SAMPLES);
  const pieceAt = (triangle: number) => ties.find(of[corners[triangle * 3]!]!);
  const piece = Int32Array.from(on, pieceAt);
  interface Part { n: number; low: number[]; high: number[] }
  const parts = new Map<number, Part>();
  piece.forEach((p, i) => {
    let part = parts.get(p);
    if (!part) parts.set(p, (part = { n: 0, low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity] }));
    part.n++;
    for (let k = 0; k < 3; k++) { part.low[k] = Math.min(part.low[k]!, at[i * 3 + k]!); part.high[k] = Math.max(part.high[k]!, at[i * 3 + k]!); }
  });
  if (parts.size < 2) return null;
  const cell = size / CELLS;

  /** For each piece, how many of its samples have something in the same place on the other side. */
  const mirrored = (body: Around, axis: number, middle: number) => {
    const alike = new Map<number, number>();
    let sum = 0;
    const v = [0, 0, 0];
    piece.forEach((p, i) => {
      for (let k = 0; k < 3; k++) v[k] = k === axis ? 2 * middle - at[i * 3 + k]! : at[i * 3 + k]!;
      if (body.has(v[0]!, v[1]!, v[2]!)) { alike.set(p, (alike.get(p) ?? 0) + 1); sum++; }
    });
    return { alike, sum };
  };
  // The middle of a body runs through the middle of one of its larger pieces.
  const everything = new Around(at, low, cell, () => true);
  const large = [...parts.values()].sort((a, b) => b.n - a.n).slice(0, 14);
  let best = { axis: 0, middle: 0, sum: 0 };
  for (const axis of [0, 2, 1]) {
    const tried: number[] = [];
    for (const p of [{ low, high }, ...large]) {
      const middle = (p.low[axis]! + p.high[axis]!) / 2;
      if (tried.some((t) => Math.abs(t - middle) < cell * 0.3)) continue;
      tried.push(middle);
      const { sum } = mirrored(everything, axis, middle);
      if (sum > best.sum * 1.02) best = { axis, middle, sum };
    }
  }

  const { axis, middle } = best;
  const crosses = (p: Part) => Math.min(middle - p.low[axis]!, p.high[axis]! - middle) > (p.high[axis]! - p.low[axis]!) * 0.2;
  const twin = (p: Part) => [...parts.values()].some((o) => o !== p && [0, 1, 2].every((k) => {
    // Small pieces must match more closely, or every finger would be one's twin.
    const slack = Math.min(cell * 1.5, cell * 0.5 + (p.high[k]! - p.low[k]!) * 0.15);
    const [from, to] = k === axis ? [2 * middle - o.high[k]!, 2 * middle - o.low[k]!] : [o.low[k]!, o.high[k]!];
    return Math.abs(from - p.low[k]!) < slack && Math.abs(to - p.high[k]!) < slack;
  }));
  const apart = new Set<number>();
  // Each round looks again without the things already found, since a shield may hide that a sword has no twin.
  for (let round = 0; round < 3; round++) {
    const body = new Around(at, low, cell, (i) => !apart.has(piece[i]!));
    const { alike } = mirrored(body, axis, middle);
    const found = [...parts].filter(([id, p]) => !apart.has(id) && !twin(p) && (alike.get(id) ?? 0) < p.n * (crosses(p) ? 0.35 : 0.75));
    if (!found.length) break;
    for (const [id] of found) apart.add(id);
  }
  if (!apart.size) return null;
  // A guard or a grip lies where the other hand is, so it seems to have a twin. It goes with what it touches.
  const touched = new Around(at, low, cell, (i) => apart.has(piece[i]!));
  const most = Math.max(...[...apart].map((p) => parts.get(p)!.n));
  const small = new Set([...parts].filter(([id, p]) => !apart.has(id) && p.n < most * 0.5 && !crosses(p) && !twin(p)).map(([id]) => id));
  piece.forEach((p, i) => { if (small.has(p) && touched.has(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!)) apart.add(p); });

  // Pieces that touch are one thing: the blade, guard and grip of a sword.
  const ids = [...apart];
  const nth = new Map(ids.map((p, n) => [p, n]));
  const things = new Ties(ids.length);
  const seen = new Map<number, number>();
  const cells = new Around(at, low, cell, () => false);
  const body = new Around(at, low, cell, (i) => !apart.has(piece[i]!));
  const out = new Map<number, number>();
  piece.forEach((p, i) => {
    const n = nth.get(p);
    if (n === undefined) return;
    const [x, y, z] = [at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!];
    cells.each(x, y, z, (c) => { const other = seen.get(c); if (other === undefined) seen.set(c, n); else if (other !== n) things.tie(other, n); });
  });
  const many = new Map<number, number>();
  piece.forEach((p, i) => {
    const n = nth.get(p);
    if (n === undefined) return;
    const thing = things.find(n);
    many.set(thing, (many.get(thing) ?? 0) + 1);
    if (!body.has(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!)) out.set(thing, (out.get(thing) ?? 0) + 1);
  });
  // A pouch or a plate of armour lies close to the body and stays part of it, and so do small things.
  const kept = [...many].filter(([thing, n]) => n > SAMPLES * 0.004 && (out.get(thing) ?? 0) > n * 0.4).map(([thing]) => thing);
  const number = new Map(ids.map((p, n) => [p, kept.indexOf(things.find(n)) + 1]));
  const left = piece.reduce((n, p) => n + Number(!number.get(p)), 0);
  if (!kept.length || left < SAMPLES * 0.45) return null;
  // What is left has to be the same on both sides, or this says nothing.
  const rest = new Around(at, low, cell, (i) => !number.get(piece[i]!));
  const { alike } = mirrored(rest, axis, middle);
  let same = 0;
  for (const [p, n] of alike) if (!number.get(p)) same += n;
  if (same < left * 0.85) return null;
  return Uint16Array.from({ length: Math.floor(corners.length / 3) }, (_, t) => number.get(pieceAt(t)) ?? 0);
}

/**
 * Finds a hat on a model that stands upright: a piece across its middle that is the highest of all, with
 * a head going well into it. Adds it to the things already found, or gives null when there is none.
 */
export function withHat(places: Float32Array, corners: Uint32Array, thing: Uint16Array | null): Uint16Array | null {
  const body = corners.filter((_, i) => !thing?.[Math.floor(i / 3)]);
  let [low, high] = [Infinity, -Infinity];
  for (const c of body) { low = Math.min(low, places[c * 3 + 1]!); high = Math.max(high, places[c * 3 + 1]!); }
  const tall = high - low;
  if (!(tall > 0)) return null;
  const { of, count } = numberRows(places, 3, 5000 / tall);
  const ties = tied(count, body.map((c) => of[c]!));
  interface Box { readonly low: number[]; readonly high: number[] }
  const boxes = new Map<number, Box>();
  for (const c of body) {
    const p = ties.find(of[c]!);
    let b = boxes.get(p);
    if (!b) boxes.set(p, (b = { low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity] }));
    for (let k = 0; k < 3; k++) { b.low[k] = Math.min(b.low[k]!, places[c * 3 + k]!); b.high[k] = Math.max(b.high[k]!, places[c * 3 + k]!); }
  }
  const slack = tall * 0.02;
  const hat = [...boxes].filter(([, b]) => b.high[1]! > high - slack && b.low[1]! > low + tall * 0.4).sort(([, a], [, b]) => a.low[1]! - b.low[1]!)[0];
  if (!hat) return null;
  const [, h] = hat;
  // Its band and buckle sit up on it, while a brim may hang lower than the eyes and hair of the head.
  const from = h.low[1]! + (h.high[1]! - h.low[1]!) * 0.28;
  const mine = new Set([...boxes].filter(([id, b]) => id === hat[0] || (b.low[1]! > from && [0, 2].every((k) => b.low[k]! > h.low[k]! - slack && b.high[k]! < h.high[k]! + slack))).map(([id]) => id));
  let top = -Infinity;
  for (const [id, b] of boxes) if (!mine.has(id)) top = Math.max(top, b.high[1]!);
  if (top - h.low[1]! < (h.high[1]! - h.low[1]!) * 0.2) return null;
  const next = (thing?.reduce((m, t) => Math.max(m, t), 0) ?? 0) + 1;
  return Uint16Array.from({ length: Math.floor(corners.length / 3) }, (_, t) => thing?.[t] || (mine.has(ties.find(of[corners[t * 3]!]!)) ? next : 0));
}
