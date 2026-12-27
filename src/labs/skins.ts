import { Box3, BufferAttribute, BufferGeometry, type Material, Matrix3, Matrix4, type Mesh, type Object3D, type SkinnedMesh, Vector3 } from "three";
import { standard } from "../core/pictures";
import { carriedIn, withHat } from "./carried";
import { numberRows } from "./points";
import { Solid } from "./solid";

/** One surface of a model with one material, in metres, standing on the floor and facing +Z. */
export interface Skin {
  readonly name: string;
  readonly geometry: BufferGeometry;
  readonly material: Material;
  /** Which carried thing it belongs to. Not set for the body. */
  readonly held?: number;
}
/** How a file's model is turned and sized to stand on the stage. */
export interface Stand {
  /** Quarter turns, done in this order: rolling over to its side, tipping forward, then going round to its left. */
  readonly roll?: number;
  readonly tip: number;
  readonly round: number;
  /** In metres, from the floor to the top of the head. */
  readonly height: number;
  /** Set when what the body carries is kept apart from it, and is not counted in its height. */
  readonly carries?: boolean;
  /** Set when a hat is kept apart in the same way. */
  readonly hat?: boolean;
}

export const turnOf = ({ roll = 0, tip, round }: Omit<Stand, "height">): Matrix4 =>
  new Matrix4().makeRotationY((round * Math.PI) / 2).multiply(new Matrix4().makeRotationX((tip * Math.PI) / 2)).multiply(new Matrix4().makeRotationZ((roll * Math.PI) / 2));

const meshesOf = (model: Object3D): Mesh[] => {
  model.updateMatrixWorld(true);
  const all: Mesh[] = [];
  model.traverse((o) => { if ((o as Mesh).isMesh && (o as Mesh).geometry.getAttribute("position")) all.push(o as Mesh); });
  return all;
};
const cornersOf = (g: BufferGeometry): ArrayLike<number> => g.index?.array ?? Uint32Array.from({ length: g.getAttribute("position").count }, (_, i) => i);
/** Where every point of a mesh is shown, with its skin and morphs as they stand. */
function placesOf(mesh: Mesh, to: Matrix4): Float32Array {
  const count = mesh.geometry.getAttribute("position").count;
  const out = new Float32Array(count * 3);
  const v = new Vector3();
  for (let i = 0; i < count; i++) mesh.getVertexPosition(i, v).applyMatrix4(to).toArray(out, i * 3);
  return out;
}

/** All the triangles of a model in one list, as its file has them. */
export interface Shell { readonly places: Float32Array; readonly corners: Uint32Array }
export function shellOf(model: Object3D): Shell {
  const parts = meshesOf(model).map((m) => ({ places: placesOf(m, m.matrixWorld), corners: cornersOf(m.geometry) }));
  const places = new Float32Array(parts.reduce((n, p) => n + p.places.length, 0));
  const corners = new Uint32Array(parts.reduce((n, p) => n + p.corners.length - (p.corners.length % 3), 0));
  let [at, c] = [0, 0];
  for (const p of parts) {
    places.set(p.places, at * 3);
    for (let i = 0; i < p.corners.length - (p.corners.length % 3); i++) corners[c++] = at + p.corners[i]!;
    at += p.places.length / 3;
  }
  return { places, corners };
}

/** Kept by model, which is not changed after it was opened. */
const known = new WeakMap<Object3D, Uint16Array | null>();
/** The things a model carries: for each triangle of its shell the number of its thing, or null for none. */
export function carriedBy(model: Object3D, shell?: Shell): Uint16Array | null {
  if (!known.has(model)) { const { places, corners } = shell ?? shellOf(model); known.set(model, carriedIn(places, corners)); }
  return known.get(model)!;
}

/** What is kept apart from the body, by the way it stands. Null also when a hat is asked for and there is none. */
export function apartFrom(model: Object3D, stand: Omit<Stand, "height">): Uint16Array | null {
  const thing = stand.carries ? carriedBy(model) : null;
  if (!stand.hat) return thing;
  const { places, corners } = shellOf(model);
  const turn = turnOf(stand);
  const v = new Vector3();
  for (let i = 0; i < places.length; i += 3) v.fromArray(places, i).applyMatrix4(turn).toArray(places, i);
  return withHat(places, corners, thing);
}

/** Takes the surfaces of a model as they stand in its file, leaving any skeleton behind. */
export function skinsOf(model: Object3D, stand: Stand): Skin[] {
  const turn = turnOf(stand);
  const skins: Skin[] = [];
  const plain = new Map<Material, Material>();
  const v = new Vector3();
  const thing = apartFrom(model, stand);
  let before = 0;
  for (const mesh of meshesOf(model)) {
    const from = mesh.geometry;
    const to = turn.clone().multiply(mesh.matrixWorld);
    const count = from.getAttribute("position").count;
    const flat = new BufferGeometry().setAttribute("position", new BufferAttribute(placesOf(mesh, to), 3));
    const normal = from.getAttribute("normal");
    if (normal && !(mesh as SkinnedMesh).isSkinnedMesh) {
      const by = new Matrix3().getNormalMatrix(to);
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) v.fromBufferAttribute(normal, i).applyMatrix3(by).normalize().toArray(out, i * 3);
      flat.setAttribute("normal", new BufferAttribute(out, 3));
    }
    for (const name of ["uv", "uv1", "color"]) {
      const a = from.getAttribute(name);
      if (!a) continue;
      const out = new Float32Array(count * a.itemSize);
      for (let i = 0; i < count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
      flat.setAttribute(name, new BufferAttribute(out, a.itemSize));
    }
    const corners = Uint32Array.from(cornersOf(from));
    // A mirrored surface would show its inside, so its triangles are turned round.
    if (to.determinant() < 0) for (let t = 0; t + 2 < corners.length; t += 3) [corners[t], corners[t + 1]] = [corners[t + 1]!, corners[t]!];
    const materials = [mesh.material].flat();
    const groups = materials.length > 1 && from.groups.length ? from.groups : [{ start: 0, count: corners.length, materialIndex: 0 }];
    for (const g of groups) {
      const material = materials[g.materialIndex ?? 0];
      const mine = corners.subarray(g.start, Math.min(g.start + g.count, corners.length));
      const all = new Set<number>();
      if (thing) for (let t = 0; t + 2 < mine.length; t += 3) all.add(thing[before + (g.start + t) / 3]!);
      for (const held of all.size ? all : [0]) {
        const part = pickCorners(flat, all.size > 1 ? mine.filter((_, i) => (thing![before + Math.floor((g.start + i) / 3)] ?? 0) === held) : mine);
        if (!part || !material) continue;
        if (!plain.has(material)) plain.set(material, standard(material));
        if (!part.getAttribute("normal")) part.computeVertexNormals();
        skins.push({ name: mesh.name || `Body ${skins.length + 1}`, geometry: part, material: plain.get(material)!, ...(held && { held }) });
      }
    }
    before += Math.floor(corners.length / 3);
  }
  if (!skins.some((s) => !s.held)) throw new Error("There is no surface in this file to give a skeleton to.");

  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = low.clone().negate();
  for (const s of skins) {
    if (s.held) continue;
    s.geometry.computeBoundingBox();
    low.min(s.geometry.boundingBox!.min);
    high.max(s.geometry.boundingBox!.max);
  }
  if (!(high.y - low.y > 1e-9)) throw new Error("This model is flat, so it cannot stand up.");
  const scale = stand.height / (high.y - low.y);
  const place = new Matrix4().makeScale(scale, scale, scale).multiply(new Matrix4().makeTranslation(-(low.x + high.x) / 2, -low.y, -(low.z + high.z) / 2));
  for (const s of skins) s.geometry.applyMatrix4(place);
  return skins;
}

/** A geometry of only these corners, with the points they share joined. */
function pickCorners(from: BufferGeometry, corners: Uint32Array): BufferGeometry | null {
  const many = corners.length - (corners.length % 3);
  if (!many) return null;
  const named = Object.entries(from.attributes);
  const wide = named.reduce((n, [, a]) => n + a.itemSize, 0);
  const total = from.getAttribute("position").count;
  // Points that are the same in every way become one, then the ones that are used are kept.
  const rows = new Float32Array(total * wide);
  let k = 0;
  for (const [, a] of named) { for (let i = 0; i < total; i++) for (let c = 0; c < a.itemSize; c++) rows[i * wide + k + c] = a.getComponent(i, c); k += a.itemSize; }
  const size = rows.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  const { of, count } = numberRows(rows, wide, Math.min(2 ** 30 / size, 1e6));
  const place = new Int32Array(count).fill(-1);
  const kept: number[] = [];
  const index = new Uint32Array(many);
  for (let i = 0; i < many; i++) {
    const p = of[corners[i]!]!;
    if (place[p]! < 0) { place[p] = kept.length; kept.push(corners[i]!); }
    index[i] = place[p]!;
  }
  const out = new BufferGeometry();
  for (const [name, a] of named) {
    const made = new Float32Array(kept.length * a.itemSize);
    kept.forEach((p, i) => { for (let c = 0; c < a.itemSize; c++) made[i * a.itemSize + c] = a.getComponent(p, c); });
    out.setAttribute(name, new BufferAttribute(made, a.itemSize));
  }
  return out.setIndex(new BufferAttribute(index, 1));
}

/** Fills a body with cells, `fine` of them from its feet to the top of its head. */
export function solidOf(all: readonly Skin[], height: number, fine = 170): Solid {
  const skins = all.filter((s) => !s.held);
  const count = skins.reduce((sum, s) => sum + s.geometry.getAttribute("position").count, 0);
  const positions = new Float32Array(count * 3);
  const corners = new Uint32Array(skins.reduce((sum, s) => sum + s.geometry.index!.count, 0));
  let [at, c] = [0, 0];
  for (const { geometry } of skins) {
    positions.set(geometry.getAttribute("position").array, at * 3);
    for (const i of geometry.index!.array) corners[c++] = at + i;
    at += geometry.getAttribute("position").count;
  }
  // Wings or a long tail would take more cells than there is room for, so the cells grow with them.
  const size = new Box3().setFromArray(positions as unknown as number[]).getSize(new Vector3());
  return new Solid(positions, corners, Math.max(height / fine, Math.cbrt((size.x * size.y * size.z) / 8e6)));
}

/** All the skins of the body as one surface, where points in the same place are one point. */
export interface Surface {
  readonly points: Float32Array;
  readonly corners: Uint32Array;
  /** For each skin, which of the points each of its own points is. Left empty for what is only carried. */
  readonly same: readonly Uint32Array[];
}
export function surfaceOf(every: readonly Skin[]): Surface {
  const skins = every.filter((s) => !s.held);
  const all = new Float32Array(skins.reduce((n, s) => n + s.geometry.getAttribute("position").count, 0) * 3);
  let at = 0;
  for (const { geometry } of skins) { all.set(geometry.getAttribute("position").array, at); at += geometry.getAttribute("position").count * 3; }
  const { of, count } = numberRows(all, 3, 5000);
  const points = new Float32Array(count * 3);
  for (let i = 0; i < of.length; i++) for (let k = 0; k < 3; k++) points[of[i]! * 3 + k] = all[i * 3 + k]!;
  const corners = new Uint32Array(skins.reduce((n, s) => n + s.geometry.index!.count, 0));
  const same: Uint32Array[] = [];
  let c = 0;
  let from = 0;
  for (const { geometry } of skins) {
    const mine = of.subarray(from, (from += geometry.getAttribute("position").count));
    same.push(mine);
    for (const i of geometry.index!.array) corners[c++] = mine[i]!;
  }
  let n = 0;
  return { points, corners, same: every.map((s) => (s.held ? new Uint32Array() : same[n++]!)) };
}
