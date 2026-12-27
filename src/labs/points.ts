/** Gives equal rows of numbers the same number, counting from 0. Rows are `wide` long, rounded to whole steps. */
export function numberRows(rows: ArrayLike<number>, wide: number, steps: number): { of: Uint32Array; count: number } {
  const n = rows.length / wide;
  const whole = new Int32Array(rows.length);
  for (let i = 0; i < rows.length; i++) whole[i] = Math.round(rows[i]! * steps);
  let room = 16;
  while (room < n * 2) room *= 2;
  const table = new Int32Array(room).fill(-1);
  const of = new Uint32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    let hash = 0x811c9dc5;
    for (let k = 0; k < wide; k++) hash = Math.imul(hash ^ whole[i * wide + k]!, 0x01000193) ^ (hash >>> 15);
    for (let at = hash & (room - 1); ; at = (at + 1) & (room - 1)) {
      const other = table[at]!;
      if (other < 0) { table[at] = i; of[i] = count++; break; }
      let same = true;
      for (let k = 0; k < wide && same; k++) same = whole[other * wide + k] === whole[i * wide + k];
      if (same) { of[i] = of[other]!; break; }
    }
  }
  return { of, count };
}

/** Groups things that are tied to each other, pair by pair. */
export class Ties {
  private readonly boss: Int32Array;
  constructor(count: number) { this.boss = Int32Array.from({ length: count }, (_, i) => i); }
  find(i: number): number { while (this.boss[i] !== i) i = this.boss[i] = this.boss[this.boss[i]!]!; return i; }
  tie(a: number, b: number): void { this.boss[this.find(a)] = this.find(b); }
}
/** Ties the points of a surface that hang together through its triangles. */
export function tied(count: number, corners: ArrayLike<number>): Ties {
  const ties = new Ties(count);
  for (let t = 0; t + 2 < corners.length; t += 3) { ties.tie(corners[t]!, corners[t + 1]!); ties.tie(corners[t + 1]!, corners[t + 2]!); }
  return ties;
}

/** Points spread evenly over a surface, always the same ones, with the triangle each lies on. */
export function sprinkle(places: ArrayLike<number>, corners: ArrayLike<number>, many: number): { at: Float32Array; on: Uint32Array } {
  const triangles = Math.floor(corners.length / 3);
  const sum = new Float64Array(triangles + 1);
  const p = (t: number, c: number, k: number) => places[corners[t * 3 + c]! * 3 + k]!;
  for (let t = 0; t < triangles; t++) {
    const [ax, ay, az] = [0, 1, 2].map((k) => p(t, 1, k) - p(t, 0, k)) as [number, number, number];
    const [bx, by, bz] = [0, 1, 2].map((k) => p(t, 2, k) - p(t, 0, k)) as [number, number, number];
    sum[t + 1] = sum[t]! + Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
  }
  const all = sum[triangles]!;
  const count = all > 0 ? many : 0;
  const at = new Float32Array(count * 3);
  const on = new Uint32Array(count);
  let t = 0;
  for (let i = 0; i < count; i++) {
    const want = ((i + 0.5) / count) * all;
    while (t < triangles - 1 && sum[t + 1]! < want) t++;
    // Two numbers that fill a square evenly, folded into the triangle.
    let [u, v] = [(i * 0.7548776662466927) % 1, (i * 0.5698402909980532) % 1];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    on[i] = t;
    for (let k = 0; k < 3; k++) at[i * 3 + k] = p(t, 0, k) + u * (p(t, 1, k) - p(t, 0, k)) + v * (p(t, 2, k) - p(t, 0, k));
  }
  return { at, on };
}
