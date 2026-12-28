import { Vector3 } from "three";
import type { Surface } from "./skins";

export const FINGERS = ["thumb", "index", "middle", "ring", "pinky"] as const;
export type FingerName = (typeof FINGERS)[number];
/** A finger's three joints from the knuckle out, and its tip. */
export interface Finger {
  readonly name: FingerName;
  readonly joints: readonly [Vector3, Vector3, Vector3];
  readonly tip: Vector3;
  /** The points of the surface that stand clear of the rest of the hand. */
  readonly own: Uint32Array;
}
/** A straight piece of the body that is not this hand, and how thick it is. */
export interface Limb { readonly a: Vector3; readonly b: Vector3; readonly thick: number }

export const toLine = (p: Vector3, a: Vector3, b: Vector3): number => {
  const [x, y, z] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const [u, v, w] = [p.x - a.x, p.y - a.y, p.z - a.z];
  const t = Math.min(Math.max((u * x + v * y + w * z) / Math.max(x * x + y * y + z * z, 1e-12), 0), 1);
  return Math.hypot(u - x * t, v - y * t, w - z * t);
};

/**
 * Finds the fingers of one hand by walking along its skin away from the wrist: a finger is where the
 * walk comes to an end far from any other end. Fingers that touch are still far apart along the skin.
 * Gives none for a hand that is a mitten or a ball.
 */
export function fingersOf(skin: Surface, wrist: Vector3, tip: Vector3, others: readonly Limb[] = []): Finger[] {
  const long = wrist.distanceTo(tip);
  const away = tip.clone().sub(wrist).divideScalar(long);
  const [start, end] = [wrist.clone().addScaledVector(away, -long * 0.2), tip.clone().addScaledVector(away, long * 0.15)];
  const mine = new Int32Array(skin.points.length / 3).fill(-1);
  const ids: number[] = [];
  const along: number[] = [];
  const v = new Vector3();
  for (let i = 0; i < mine.length; i++) {
    v.fromArray(skin.points, i * 3);
    const d = toLine(v, start, end);
    if (d > long * 0.8) continue;
    const a = (v.x - wrist.x) * away.x + (v.y - wrist.y) * away.y + (v.z - wrist.z) * away.z;
    // A hand that hangs beside a leg must not take any of the leg with it.
    if (a < -long * 0.2 || a > long * 1.35 || others.some((o) => toLine(v, o.a, o.b) / o.thick < d / (long * 0.3))) continue;
    mine[i] = ids.length;
    ids.push(i);
    along.push(a);
  }
  const corners: number[] = [];
  for (let t = 0; t < skin.corners.length; t += 3) {
    const [a, b, c] = [mine[skin.corners[t]!]!, mine[skin.corners[t + 1]!]!, mine[skin.corners[t + 2]!]!];
    if (a >= 0 && b >= 0 && c >= 0 && a !== b && b !== c && a !== c) corners.push(a, b, c);
  }
  const count = ids.length;
  if (corners.length < 60) return [];
  const at = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) at[i * 3 + k] = skin.points[ids[i]! * 3 + k]!;
  const near = neighbours(count, corners, linkPieces(at, corners, long * 0.03, away));
  const way = walk(at, near, along.flatMap((a, i) => (a <= 0 ? [i] : [])), long / 400);

  // Going back from the ends to the wrist, two fingers become one where their skins meet.
  const order = Array.from({ length: count }, (_, i) => i).filter((i) => way[i] !== Infinity).sort((a, b) => way[b]! - way[a]!);
  const boss = new Int32Array(count).fill(-1);
  const find = (i: number) => { while (boss[i] !== i) i = boss[i] = boss[boss[i]!]!; return i; };
  const web = new Map<number, number>();
  const tall = long * 0.16;
  for (const i of order) {
    boss[i] = i;
    for (let e = near.from[i]!; e < near.from[i + 1]!; e++) {
      const k = near.to[e]!;
      if (boss[k] === -1) continue;
      let [a, b] = [find(i), find(k)];
      if (a === b) continue;
      if (way[a]! < way[b]!) [a, b] = [b, a];
      if (way[b]! - way[i]! > tall) for (const p of [a, b]) if (!web.has(p)) web.set(p, way[i]!);
      boss[b] = a;
    }
  }
  const reach = order.length ? way[order[0]!]! : 0;
  const ends = [...web].filter(([t]) => way[t]! > reach * 0.4).sort((a, b) => way[b[0]]! - b[1] - (way[a[0]]! - a[1])).slice(0, 5);
  if (ends.length < 2) return [];

  const found = ends.map(([end, stop]) => {
    const own = [end];
    const has = new Uint8Array(count);
    has[end] = 1;
    for (let n = 0; n < own.length; n++) for (let e = near.from[own[n]!]!; e < near.from[own[n]! + 1]!; e++) {
      const k = near.to[e]!;
      if (!has[k] && way[k]! > stop) { has[k] = 1; own.push(k); }
    }
    // The middle of the finger, from the outlines of its skin at even steps from the web to the tip.
    const steps = 14;
    const gap = (way[end]! - stop) / steps;
    const mids = Array.from({ length: steps }, () => ({ at: new Vector3(), long: 0 }));
    const [p, q] = [new Vector3(), new Vector3()];
    for (let t = 0; t < corners.length; t += 3) {
      const three = [corners[t]!, corners[t + 1]!, corners[t + 2]!];
      if (!three.some((i) => has[i])) continue;
      const [low, high] = [Math.min(...three.map((i) => way[i]!)), Math.max(...three.map((i) => way[i]!))];
      for (let s = Math.max(0, Math.ceil((low - stop) / gap - 0.5)); s < steps && stop + (s + 0.5) * gap < high; s++) {
        const level = stop + (s + 0.5) * gap;
        const cut: Vector3[] = [];
        for (let k = 0; k < 3; k++) {
          const [a, b] = [three[k]!, three[(k + 1) % 3]!];
          if ((way[a]! > level) !== (way[b]! > level)) cut.push(p.fromArray(at, a * 3).clone().lerp(q.fromArray(at, b * 3), (level - way[a]!) / (way[b]! - way[a]!)));
        }
        if (cut.length < 2) continue;
        const l = cut[0]!.distanceTo(cut[1]!);
        mids[s]!.at.addScaledVector(cut[0]!, l / 2).addScaledVector(cut[1]!, l / 2);
        mids[s]!.long += l;
      }
    }
    const line = [new Vector3().fromArray(at, end * 3), ...mids.reverse().filter((m) => m.long > 0).map((m) => m.at.divideScalar(m.long))];
    const far = [0];
    for (let i = 1; i < line.length; i++) far.push(far[i - 1]! + line[i]!.distanceTo(line[i - 1]!));
    const free = far.at(-1)!;
    const base = line.at(-1)!;
    const back = base.clone().sub(line[Math.max(0, line.length - 7)]!).normalize();
    const to = (d: number) => {
      if (d >= free) return base.clone().addScaledVector(back, d - free);
      const i = Math.max(1, far.findIndex((f) => f >= d));
      return line[i - 1]!.clone().lerp(line[i]!, (d - far[i - 1]!) / Math.max(far[i]! - far[i - 1]!, 1e-9));
    };
    return { tip: line[0]!, free, to, base, aim: back.clone().negate(), own: Uint32Array.from(own, (i) => ids[i]!) };
  });

  // The thumb ends nearest the wrist and points away from the other fingers.
  const odd = (f: (typeof found)[number]) => f.aim.dot(found.reduce((m, o) => (o === f ? m : m.add(o.aim)), new Vector3()).normalize()) + f.tip.distanceTo(wrist) / long;
  const thumb = found.reduce((a, b) => (odd(b) < odd(a) ? b : a));
  const rest = found.filter((f) => f !== thumb).map((f) => ({ ...f, whole: f.free + long * 0.08 }));
  // The others lie side by side, the first one next to the thumb.
  const along4 = rest.reduce((m, f) => m.add(f.aim), new Vector3()).normalize();
  const sides = rest.map((f) => { const p = f.to(f.free * 0.6); return p.addScaledVector(along4, -p.dot(along4)); });
  let across = new Vector3();
  for (const a of sides) for (const b of sides) if (a.distanceTo(b) > across.length()) across = b.clone().sub(a);
  const root = thumb.to(thumb.free);
  const side = (i: number) => sides[i]!.dot(across);
  const order4 = rest.map((_, i) => i).sort((a, b) => side(a) - side(b));
  if (rest.length > 1 && sides[order4[0]!]!.distanceTo(root.clone().addScaledVector(along4, -root.dot(along4))) > sides[order4.at(-1)!]!.distanceTo(root.clone().addScaledVector(along4, -root.dot(along4)))) order4.reverse();
  const names: readonly FingerName[] = ([["middle"], ["index", "middle"], ["index", "middle", "pinky"], ["index", "middle", "ring", "pinky"]] as const)[rest.length - 1]!;
  // Fingers that touch seem to begin too late, so each is held to the length the others give it.
  const share = { thumb: 1, index: 0.9, middle: 1, ring: 0.9, pinky: 0.75 };
  const lengths = order4.map((n, i) => rest[n]!.whole / share[names[i]!]).sort((a, b) => b - a);
  const usual = lengths[Math.min(1, lengths.length - 1)]!;
  // Knuckles lie a little inside the hand, and the thumb's first joint is close by the wrist.
  const second = thumb.to((thumb.free + long * 0.19) * 0.69);
  const out: Finger[] = [{ name: "thumb", tip: thumb.tip, own: thumb.own, joints: [wrist.clone().addScaledVector(second.clone().sub(wrist).normalize(), long * 0.2), second, thumb.to((thumb.free + long * 0.19) * 0.33)] }];
  order4.forEach((n, i) => {
    const f = rest[n]!;
    const name = names[i]!;
    const whole = Math.min(Math.max(f.whole, usual * share[name] * 0.9), usual * share[name] * 1.1);
    out.push({ name, tip: f.tip, own: f.own, joints: [f.to(whole), f.to(whole * 0.63), f.to(whole * 0.32)] });
  });
  return out;
}

interface Near { readonly from: Uint32Array; readonly to: Uint32Array }
/** The points each point is joined to, one list after another. `links` are more pairs to join. */
export function neighbours(count: number, corners: ArrayLike<number>, links: readonly number[] = []): Near {
  const from = new Uint32Array(count + 1);
  for (const i of links) from[i + 1]!++;
  for (let c = 0; c < corners.length; c++) from[corners[c]! + 1]! += 2;
  for (let i = 0; i < count; i++) from[i + 1]! += from[i]!;
  const to = new Uint32Array(corners.length * 2 + links.length);
  const at = from.slice(0, count);
  for (let t = 0; t < corners.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = corners[t + k]!;
    to[at[a]!++] = corners[t + ((k + 1) % 3)]!;
    to[at[a]!++] = corners[t + ((k + 2) % 3)]!;
  }
  for (let l = 0; l < links.length; l += 2) { to[at[links[l]!]!++] = links[l + 1]!; to[at[links[l + 1]!]!++] = links[l]!; }
  return { from, to };
}

/**
 * Pairs of points that tie a surface made of loose pieces together, each piece to the ones it nearly
 * touches. Machines and armour often have fingers made of separate parts. Parts that follow each other
 * along the hand are tied before parts that lie side by side.
 */
function linkPieces(at: Float32Array, corners: readonly number[], close: number, away: Vector3): number[] {
  const count = at.length / 3;
  const boss = Int32Array.from({ length: count }, (_, i) => i);
  const find = (i: number) => { while (boss[i] !== i) i = boss[i] = boss[boss[i]!]!; return i; };
  for (let t = 0; t < corners.length; t += 3) { boss[find(corners[t]!)] = find(corners[t + 1]!); boss[find(corners[t + 1]!)] = find(corners[t + 2]!); }
  const used = new Set(corners);
  const links: number[] = [];
  for (let reach = close; reach < close * 60; reach *= 3) {
    const piece = Int32Array.from({ length: count }, (_, i) => find(i));
    const pieces = new Set([...used].map((i) => piece[i]!));
    if (pieces.size < 2) break;
    const middles = new Map<number, { at: Vector3; n: number; wide: number }>();
    for (const i of used) {
      const m = middles.get(piece[i]!) ?? { at: new Vector3(), n: 0, wide: 0 };
      m.at.x += at[i * 3]!; m.at.y += at[i * 3 + 1]!; m.at.z += at[i * 3 + 2]!;
      m.n++;
      middles.set(piece[i]!, m);
    }
    for (const m of middles.values()) m.at.divideScalar(m.n);
    const offLine = (from: Vector3, to: Vector3) => { const v = to.clone().sub(from); return v.addScaledVector(away, -v.dot(away)).length(); };
    const v = new Vector3();
    for (const i of used) { const m = middles.get(piece[i]!)!; m.wide = Math.max(m.wide, offLine(m.at, v.fromArray(at, i * 3))); }
    // How far one part lies beside another, more than the width of the wider one explains.
    const beside = (a: number, b: number) => { const [p, q] = [middles.get(a)!, middles.get(b)!]; return Math.max(0, offLine(p.at, q.at) - Math.max(p.wide, q.wide)); };
    const boxes = new Map<number, number[]>();
    const box = (i: number, x = 0, y = 0, z = 0) => (Math.floor(at[i * 3]! / reach) + x + 5000) + 10000 * ((Math.floor(at[i * 3 + 1]! / reach) + y + 5000) + 10000 * (Math.floor(at[i * 3 + 2]! / reach) + z + 5000));
    for (const i of used) { const b = box(i); const l = boxes.get(b); if (l) l.push(i); else boxes.set(b, [i]); }
    // For each point its nearest one in every other piece about it, then the closest pieces first.
    const pairs = new Map<number, { d: number; all: { d: number; i: number; k: number }[] }>();
    for (const i of used) {
      const best = new Map<number, { d: number; i: number; k: number }>();
      for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) for (const k of boxes.get(box(i, x, y, z)) ?? []) {
        if (piece[k]! <= piece[i]!) continue;
        const d = Math.hypot(at[i * 3]! - at[k * 3]!, at[i * 3 + 1]! - at[k * 3 + 1]!, at[i * 3 + 2]! - at[k * 3 + 2]!);
        if (d < (best.get(piece[k]!)?.d ?? reach)) best.set(piece[k]!, { d, i, k });
      }
      for (const [other, b] of best) {
        const key = piece[i]! * count + other;
        const pair = pairs.get(key) ?? { d: Infinity, all: [] };
        pair.d = Math.min(pair.d, b.d);
        pair.all.push(b);
        pairs.set(key, pair);
      }
    }
    const cost = new Map([...pairs].map(([key, p]) => [p, p.d + 0.5 * beside(Math.floor(key / count), key % count)]));
    for (const { d, all } of [...pairs.values()].sort((a, b) => cost.get(a)! - cost.get(b)!)) {
      const [a, b] = [find(all[0]!.i), find(all[0]!.k)];
      if (a === b) continue;
      boss[a] = b;
      for (const l of all) if (l.d <= d + close * 0.7) links.push(l.i, l.k);
    }
  }
  return links;
}

/** The way along the skin to every point from the ones in `starts`. */
export function walk(at: Float32Array, near: Near, starts: readonly number[], wide: number): Float32Array {
  const way = new Float32Array(at.length / 3).fill(Infinity);
  // Lists of points about as far as each other, so the nearest are always taken first.
  const lists: number[][] = [];
  const put = (i: number, d: number) => { way[i] = d; (lists[Math.floor(d / wide)] ??= []).push(i); };
  for (const i of starts) put(i, 0);
  for (let l = 0; l < lists.length; l++) {
    const list = lists[l];
    if (list) for (let n = 0; n < list.length; n++) {
      const i = list[n]!;
      if (Math.floor(way[i]! / wide) !== l) continue;
      for (let e = near.from[i]!; e < near.from[i + 1]!; e++) {
        const k = near.to[e]!;
        // Rounded as it is kept, or a point could seem to get nearer for ever.
        const d = Math.fround(way[i]! + Math.hypot(at[i * 3]! - at[k * 3]!, at[i * 3 + 1]! - at[k * 3 + 1]!, at[i * 3 + 2]! - at[k * 3 + 2]!));
        if (d < way[k]!) put(k, d);
      }
    }
  }
  return way;
}
