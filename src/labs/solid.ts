import { Vector3 } from "three";

/** Steps between touching cells, costing 10, 14 or 17 for a straight, slanted or corner step. */
const COSTS = [0, 10, 14, 17] as const;
const STEP = 10;

/** A body filled with small cells, so distances can be measured through its inside. */
export class Solid {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly from: Vector3;
  readonly inside: Uint8Array;
  /** The way to each of the 26 cells around one, and what a step there costs. */
  private readonly around: Int32Array;
  private readonly costs: Int32Array;

  /** `positions` are the corners of triangles in metres, three numbers a corner, standing on y = 0. */
  constructor(positions: Float32Array, corners: ArrayLike<number>, readonly cell: number) {
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = low.clone().negate();
    const v = new Vector3();
    for (let i = 0; i < positions.length; i += 3) {
      v.fromArray(positions, i);
      low.min(v);
      high.max(v);
    }
    // Two empty cells all round, so looking next door never leaves the grid.
    this.from = low.subScalar(cell * 2);
    const count = (k: "x" | "y" | "z") => Math.ceil((high[k] - low[k]) / cell) + 3;
    [this.nx, this.ny, this.nz] = [count("x"), count("y"), count("z")];
    this.inside = new Uint8Array(this.nx * this.ny * this.nz);
    const around: [number, number][] = [];
    for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      const cost = COSTS[Math.abs(x) + Math.abs(y) + Math.abs(z)]!;
      if (cost) around.push([x + this.nx * (y + this.ny * z), cost]);
    }
    this.around = Int32Array.from(around, (a) => a[0]);
    this.costs = Int32Array.from(around, (a) => a[1]);
    this.markSurface(positions, corners);
    this.fill();
    this.join();
  }

  index(x: number, y: number, z: number): number {
    const at = (v: number, from: number, n: number) => Math.min(Math.max(Math.floor((v - from) / this.cell), 1), n - 2);
    return at(x, this.from.x, this.nx) + this.nx * (at(y, this.from.y, this.ny) + this.ny * at(z, this.from.z, this.nz));
  }
  centre(i: number, out = new Vector3()): Vector3 {
    const x = i % this.nx;
    const y = Math.floor(i / this.nx) % this.ny;
    const z = Math.floor(i / (this.nx * this.ny));
    return out.set(x + 0.5, y + 0.5, z + 0.5).multiplyScalar(this.cell).add(this.from);
  }

  private markSurface(p: Float32Array, corners: ArrayLike<number>): void {
    const [a, b, c, v] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    for (let t = 0; t < corners.length; t += 3) {
      a.fromArray(p, corners[t]! * 3);
      b.fromArray(p, corners[t + 1]! * 3).sub(a);
      c.fromArray(p, corners[t + 2]! * 3).sub(a);
      const n = Math.max(1, Math.ceil((Math.max(b.length(), c.length(), v.subVectors(b, c).length()) / this.cell) * 2));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        v.copy(a).addScaledVector(b, i / n).addScaledVector(c, j / n);
        this.inside[this.index(v.x, v.y, v.z)] = 1;
      }
    }
  }

  /**
   * Fills what the surface closes in. A cell the outside air reaches still counts when the surface
   * shuts it in on five of its six sides, since clothes are often open tubes with no body in them.
   */
  private fill(): void {
    const { inside, nx, ny, nz } = this;
    const layer = nx * ny;
    const all = inside.length;
    const shut = new Uint8Array(all);
    // Goes through the cells row by row, there and back, and remembers which lines have met the surface.
    const met = new Uint8Array(layer);
    const row = (from: number, n: number) => { for (let i = 0; i < n; i++) { if (inside[from + i]) met[i] = 1; else shut[from + i]! += met[i]!; } };
    for (let from = 0; from < all; from += nx) {
      let hit = 0;
      for (let i = from; i < from + nx; i++) { if (inside[i]) hit = 1; else shut[i]! += hit; }
      hit = 0;
      for (let i = from + nx - 1; i >= from; i--) { if (inside[i]) hit = 1; else shut[i]! += hit; }
    }
    for (let from = 0; from < all; from += layer) {
      met.fill(0);
      for (let j = 0; j < ny; j++) row(from + j * nx, nx);
      met.fill(0);
      for (let j = ny - 1; j >= 0; j--) row(from + j * nx, nx);
    }
    met.fill(0);
    for (let k = 0; k < nz; k++) row(k * layer, layer);
    met.fill(0);
    for (let k = nz - 1; k >= 0; k--) row(k * layer, layer);

    const air = new Uint8Array(all);
    const queue = new Int32Array(all);
    let end = 1;
    air[0] = 1;
    const visit = (next: number) => { if (next >= 0 && next < all && !air[next] && !inside[next]) { air[next] = 1; queue[end++] = next; } };
    for (let at = 0; at < end; at++) {
      const now = queue[at]!;
      visit(now - 1); visit(now + 1); visit(now - nx); visit(now + nx); visit(now - layer); visit(now + layer);
    }
    for (let i = 0; i < all; i++) if (!inside[i] && (!air[i] || shut[i]! >= 5)) inside[i] = 1;
    // The empty rim must stay empty.
    inside.fill(0, 0, layer);
    inside.fill(0, all - layer);
    for (let from = 0; from < all; from += layer) {
      inside.fill(0, from, from + nx);
      inside.fill(0, from + layer - nx, from + layer);
      for (let j = 0; j < ny; j++) inside[from + j * nx] = inside[from + j * nx + nx - 1] = 0;
    }
  }

  /** Ties loose pieces, such as buttons or eyes, to the largest piece by the shortest way there. */
  private join(): void {
    const { inside, around } = this;
    const piece = new Int32Array(inside.length);
    const pieces: Int32Array[] = [];
    const queue = new Int32Array(inside.length);
    for (let i = 0; i < inside.length; i++) {
      if (!inside[i] || piece[i]) continue;
      let end = 1;
      queue[0] = i;
      piece[i] = pieces.length + 1;
      for (let at = 0; at < end; at++) for (let n = 0; n < around.length; n++) {
        const next = queue[at]! + around[n]!;
        if (inside[next] && !piece[next]) { piece[next] = pieces.length + 1; queue[end++] = next; }
      }
      pieces.push(queue.slice(0, end));
    }
    if (pieces.length < 2) return;
    const main = pieces.reduce((best, p) => (p.length > best.length ? p : best));
    const cameFrom = new Int32Array(inside.length).fill(-1);
    let end = main.length;
    queue.set(main);
    for (const i of main) cameFrom[i] = i;
    for (let at = 0; at < end; at++) for (const s of [1, this.nx, this.nx * this.ny]) for (const next of [queue[at]! - s, queue[at]! + s]) {
      if (next < 0 || next >= inside.length || cameFrom[next] !== -1) continue;
      cameFrom[next] = queue[at]!;
      queue[end++] = next;
      if (!piece[next]) continue;
      for (let i = queue[at]!; !inside[i]; i = cameFrom[i]!) inside[i] = 1;
      for (const i of pieces[piece[next]! - 1]!) if (cameFrom[i] === -1) { cameFrom[i] = i; queue[end++] = i; }
    }
  }

  /**
   * The way through the body from the nearest seed to every cell, in metres. Cells outside are Infinity.
   * `through` can close the step between two cells that touch.
   */
  distances(seeds: Iterable<number>, through?: (from: number, to: number) => boolean): Float32Array {
    const { inside, around, costs } = this;
    const far = new Int32Array(inside.length).fill(0x7fffffff);
    // Steps cost 17 at most, so 18 waiting lists, one for each distance ahead, are enough.
    const lists: number[][] = Array.from({ length: 18 }, () => []);
    let waiting = 0;
    for (const s of seeds) if (inside[s] && far[s] !== 0) { far[s] = 0; lists[0]!.push(s); waiting++; }
    for (let now = 0; waiting > 0; now++) {
      const list = lists[now % 18]!;
      for (const i of list) {
        if (far[i] !== now) continue;
        for (let n = 0; n < around.length; n++) {
          const next = i + around[n]!;
          const long = now + costs[n]!;
          if (inside[next] && long < far[next]! && (!through || through(i, next))) { far[next] = long; lists[long % 18]!.push(next); waiting++; }
        }
      }
      waiting -= list.length;
      list.length = 0;
    }
    const out = new Float32Array(far.length);
    for (let i = 0; i < far.length; i++) out[i] = far[i] === 0x7fffffff ? Infinity : (far[i]! / STEP) * this.cell;
    return out;
  }

  /** Reads a distance between cells, so it changes smoothly. `only` can leave out some of the cells about it. */
  blend(way: Float32Array, x: number, y: number, z: number, only?: (cell: number) => boolean): number {
    const { nx, ny, cell, from } = this;
    const [gx, gy, gz] = [(x - from.x) / cell - 0.5, (y - from.y) / cell - 0.5, (z - from.z) / cell - 0.5];
    const [i, j, k] = [Math.floor(gx), Math.floor(gy), Math.floor(gz)];
    let sum = 0;
    let part = 0;
    for (let c = 0; c < 8; c++) {
      const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
      const at = i + a + nx * (j + b + ny * (k + d));
      const v = way[at]!;
      if (!Number.isFinite(v) || (only && !only(at))) continue;
      const w = Math.abs(1 - a - (gx - i)) * Math.abs(1 - b - (gy - j)) * Math.abs(1 - d - (gz - k));
      sum += v * w;
      part += w;
    }
    return part > 1e-6 ? sum / part : way[this.index(x, y, z)]!;
  }

  nearest(to: Vector3): number {
    const v = new Vector3();
    let best = 0;
    let away = Infinity;
    for (let i = 0; i < this.inside.length; i++) if (this.inside[i]) {
      const d = this.centre(i, v).distanceToSquared(to);
      if (d < away) { away = d; best = i; }
    }
    return best;
  }

  /** The middle of the body's depth seen from the front at a place, or at the nearest place it has any. */
  depthAt(x: number, y: number): number {
    const start = this.index(x, y, 0) % (this.nx * this.ny);
    const [cx, cy] = [start % this.nx, Math.floor(start / this.nx)];
    for (let reach = 0; reach < Math.max(this.nx, this.ny); reach++) {
      let best: { away: number; z: number } | null = null;
      for (let j = Math.max(0, cy - reach); j <= Math.min(this.ny - 1, cy + reach); j++) for (let i = Math.max(0, cx - reach); i <= Math.min(this.nx - 1, cx + reach); i++) {
        if (Math.max(Math.abs(i - cx), Math.abs(j - cy)) !== reach) continue;
        const z = this.middle(i, j);
        const away = Math.hypot(i - cx, j - cy);
        if (z !== null && (!best || away < best.away)) best = { away, z };
      }
      if (best) return best.z;
    }
    return 0;
  }
  private middle(i: number, j: number): number | null {
    let long = 0;
    let mid = 0;
    for (let k = 0, run = 0; k < this.nz; k++) {
      run = this.inside[i + this.nx * (j + this.ny * k)] ? run + 1 : 0;
      if (run > long) { long = run; mid = k + 1 - run / 2; }
    }
    return long ? this.from.z + mid * this.cell : null;
  }
}
