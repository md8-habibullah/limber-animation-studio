import { Bone, Box3, BufferAttribute, BufferGeometry, Group, type Material, Matrix3, Matrix4, type Mesh, type MeshBasicMaterial, type MeshPhongMaterial, MeshStandardMaterial, type Object3D, Quaternion, Skeleton, SkinnedMesh, Vector3 } from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";
import { Solid } from "./solid";

/** The places a person marks on the body, seen from the front. `_l` is the body's own left. */
export const MARKS = ["neck", "groin", "shoulder_l", "elbow_l", "wrist_l", "knee_l", "ankle_l", "shoulder_r", "elbow_r", "wrist_r", "knee_r", "ankle_r"] as const;
export type Mark = (typeof MARKS)[number];
export type Marks = Record<Mark, readonly [x: number, y: number]>;

/** One surface of a model with one material, in metres, standing on the floor and facing +Z. */
export interface Skin {
  readonly name: string;
  readonly geometry: BufferGeometry;
  readonly material: Material;
}
/** How a file's model is turned and sized to stand on the stage. */
export interface Stand {
  /** Quarter turns: tipping forward, then round to its left. */
  readonly tip: number;
  readonly round: number;
  /** In metres, from the floor to the top of the head. */
  readonly height: number;
}

/** Guesses how to stand a model up. With its arms out, a body is least deep from front to back. */
export function guessStand(model: Object3D): Stand {
  model.updateMatrixWorld(true);
  const size = new Box3().setFromObject(model, true).getSize(new Vector3());
  const tip = size.y < Math.min(size.x, size.z) * 0.7 ? 3 : 0;
  const [tall, deep] = tip ? [size.z, size.y] : [size.y, size.z];
  // Files are in metres or centimetres. Anything else gets a grown person's height.
  const height = [tall, tall / 100].find((h) => h >= 0.5 && h <= 3.5) ?? 1.75;
  return { tip, round: size.x < deep * 0.7 ? 1 : 0, height };
}

/** Whether the toes point away from the front, so the body needs to be turned right round. */
export function facesBack(solid: Solid, marks: Marks): boolean {
  let lean = 0;
  const v = new Vector3();
  for (const s of ["l", "r"] as const) {
    const [x, y] = marks[`ankle_${s}`];
    const z = solid.depthAt(x, y);
    let [front, back] = [0, 0];
    for (let i = 0; i < solid.inside.length; i++) if (solid.inside[i] && solid.centre(i, v).y < y && Math.abs(v.x - x) < y) {
      front = Math.max(front, v.z - z);
      back = Math.max(back, z - v.z);
    }
    lean += front - back;
  }
  return lean < 0;
}

/** Takes the surfaces of a model as they stand in its file, leaving any skeleton behind. */
export function skinsOf(model: Object3D, stand: Stand): Skin[] {
  model.updateMatrixWorld(true);
  const turn = new Matrix4().makeRotationY((stand.round * Math.PI) / 2).multiply(new Matrix4().makeRotationX((stand.tip * Math.PI) / 2));
  const skins: Skin[] = [];
  const plain = new Map<Material, Material>();
  const v = new Vector3();
  model.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !mesh.geometry.getAttribute("position")) return;
    const from = mesh.geometry;
    const to = turn.clone().multiply(mesh.matrixWorld);
    const count = from.getAttribute("position").count;
    const place = new Float32Array(count * 3);
    // This reads a skinned or morphed surface where its file shows it.
    for (let i = 0; i < count; i++) mesh.getVertexPosition(i, v).applyMatrix4(to).toArray(place, i * 3);
    const flat = new BufferGeometry().setAttribute("position", new BufferAttribute(place, 3));
    const normal = from.getAttribute("normal");
    if (normal && !(mesh as SkinnedMesh).isSkinnedMesh) {
      const by = new Matrix3().getNormalMatrix(to);
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) v.fromBufferAttribute(normal, i).applyMatrix3(by).normalize().toArray(out, i * 3);
      flat.setAttribute("normal", new BufferAttribute(out, 3));
    }
    for (const name of ["uv", "uv1", "color"]) {
      const a = from.getAttribute(name);
      if (a) flat.setAttribute(name, new BufferAttribute(Float32Array.from({ length: count * a.itemSize }, (_, i) => a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize)), a.itemSize));
    }
    const corners = from.index ? Array.from(from.index.array) : Array.from({ length: count }, (_, i) => i);
    // A mirrored surface would show its inside, so its triangles are turned round.
    if (to.determinant() < 0) for (let t = 0; t + 2 < corners.length; t += 3) [corners[t], corners[t + 1]] = [corners[t + 1]!, corners[t]!];
    const materials = [mesh.material].flat();
    const groups = materials.length > 1 && from.groups.length ? from.groups : [{ start: 0, count: corners.length, materialIndex: 0 }];
    for (const g of groups) {
      const part = pickCorners(flat, corners.slice(g.start, Math.min(g.start + g.count, corners.length)));
      const material = materials[g.materialIndex ?? 0];
      if (!part || !material) continue;
      if (!plain.has(material)) plain.set(material, standard(material));
      if (!part.getAttribute("normal")) part.computeVertexNormals();
      skins.push({ name: mesh.name || `Body ${skins.length + 1}`, geometry: part, material: plain.get(material)! });
    }
  });
  if (!skins.length) throw new Error("There is no surface in this file to give a skeleton to.");

  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = low.clone().negate();
  for (const s of skins) {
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

/** The older kinds of material that OBJ and FBX files bring, as the kind that GLB files can hold. */
function standard(from: Material): Material {
  if ((from as MeshStandardMaterial).isMeshStandardMaterial || (from as MeshBasicMaterial).isMeshBasicMaterial) return from;
  const { color, map, normalMap, emissive, emissiveMap } = from as MeshPhongMaterial;
  const to = new MeshStandardMaterial({ name: from.name, roughness: 0.8, side: from.side, transparent: from.transparent, opacity: from.opacity, alphaTest: from.alphaTest, vertexColors: from.vertexColors });
  if (color) to.color.copy(color);
  if (emissive) to.emissive.copy(emissive);
  return Object.assign(to, { map: map ?? null, normalMap: normalMap ?? null, emissiveMap: emissiveMap ?? null });
}

/** A geometry of only these corners, with the points they share joined. */
function pickCorners(from: BufferGeometry, corners: readonly number[]): BufferGeometry | null {
  const count = corners.length - (corners.length % 3);
  if (!count) return null;
  const out = new BufferGeometry();
  for (const [name, a] of Object.entries(from.attributes)) {
    const made = new Float32Array(count * a.itemSize);
    for (let i = 0; i < count; i++) for (let k = 0; k < a.itemSize; k++) made[i * a.itemSize + k] = a.getComponent(corners[i]!, k);
    out.setAttribute(name, new BufferAttribute(made, a.itemSize));
  }
  return mergeVertices(out, 1e-6);
}

export function solidOf(skins: readonly Skin[], height: number): Solid {
  const count = skins.reduce((sum, s) => sum + s.geometry.getAttribute("position").count, 0);
  const positions = new Float32Array(count * 3);
  const corners: number[] = [];
  let at = 0;
  for (const { geometry } of skins) {
    positions.set(geometry.getAttribute("position").array, at * 3);
    for (const i of geometry.index!.array) corners.push(at + i);
    at += geometry.getAttribute("position").count;
  }
  return new Solid(positions, corners, height / 170);
}

/** Cells of the body in one level slice, gathered into the pieces that touch from side to side. */
function slice(solid: Solid, y: number): { from: number; to: number; cells: number; z: number }[] {
  const { nx, ny, nz, inside, cell } = solid;
  const j = Math.min(Math.max(Math.floor((y - solid.from.y) / cell), 0), ny - 1);
  const pieces: { from: number; to: number; cells: number; z: number }[] = [];
  let open = false;
  for (let i = 0; i < nx; i++) {
    let cells = 0;
    let z = 0;
    for (let k = 0; k < nz; k++) if (inside[i + nx * (j + ny * k)]) { cells++; z += k + 0.5; }
    if (!cells) { open = false; continue; }
    if (!open) pieces.push({ from: solid.from.x + i * cell, to: 0, cells: 0, z: 0 });
    open = true;
    const p = pieces.at(-1)!;
    p.to = solid.from.x + (i + 1) * cell;
    p.cells += cells;
    p.z += z;
  }
  return pieces.map((p) => ({ ...p, z: solid.from.z + (p.z / p.cells) * cell }));
}

/** A first guess at the marks for a body standing with its arms out, level or lowered. */
export function guessMarks(solid: Solid): Marks {
  const top = solid.from.y + (solid.ny - 1) * solid.cell;
  const crown = slice(solid, top * 0.96).reduce((a, b) => (a.cells > b.cells ? a : b), { from: 0, to: 0, cells: 0, z: 0 });
  const mid = (crown.from + crown.to) / 2;

  // The groin is where the space between the legs ends, found by going down from the belly.
  const covers = (y: number) => slice(solid, y).find((p) => p.from <= mid && p.to >= mid);
  let groin = top * 0.56;
  while (groin > 0 && covers(groin)) groin -= solid.cell;
  // Without a gap, as under a long skirt, the usual height serves.
  if (groin < top * 0.12) groin = top * 0.47;

  const arms = ([1, -1] as const).map((s) => armOf(solid, mid, s, top));
  const shoulder = (arms[0]!.shoulder[1] + arms[1]!.shoulder[1]) / 2;
  // The neck is the first narrowing above the shoulders. A stout one can be wider than the crown.
  let neck = shoulder;
  const wide = (y: number) => covers(y)?.cells ?? Infinity;
  while (neck < top * 0.95 && [1, 2, 3].some((n) => wide(neck + n * solid.cell) <= wide(neck))) neck += solid.cell;
  neck += top * 0.005;

  const hip = groin + top * HIP_ABOVE_GROIN;
  const legs = ([1, -1] as const).map((s) => {
    const at = (y: number): [number, number] => {
      const mine = slice(solid, y).map((p) => (s > 0 ? { ...p, from: Math.max(p.from, mid) } : { ...p, to: Math.min(p.to, mid) })).filter((p) => p.to - p.from > solid.cell * 2);
      const near = mine.sort((a, b) => Math.abs((a.from + a.to) / 2 - mid) - Math.abs((b.from + b.to) / 2 - mid))[0];
      return [near ? (near.from + near.to) / 2 : mid + s * top * 0.06, y];
    };
    return { ankle: at(hip * 0.112), knee: at(hip * 0.571) };
  });
  const out = { neck: [mid, neck], groin: [mid, groin] } as Record<Mark, [number, number]>;
  (["l", "r"] as const).forEach((s, n) => {
    out[`shoulder_${s}`] = arms[n]!.shoulder;
    out[`elbow_${s}`] = arms[n]!.elbow;
    out[`wrist_${s}`] = arms[n]!.wrist;
    out[`knee_${s}`] = legs[n]!.knee;
    out[`ankle_${s}`] = legs[n]!.ankle;
  });
  // Most bodies are made the same on both sides, so small differences are the guess's own.
  for (const part of ["shoulder", "elbow", "wrist", "knee", "ankle"] as const) {
    const [l, r] = [out[`${part}_l`], out[`${part}_r`]];
    const [x, y] = [(l[0] - r[0]) / 2, (l[1] + r[1]) / 2];
    if (Math.abs(l[0] + r[0] - 2 * mid) > top * 0.05 || Math.abs(l[1] - r[1]) > top * 0.04) continue;
    out[`${part}_l`] = [mid + x, y];
    out[`${part}_r`] = [mid - x, y];
  }
  return out;
}
const HIP_ABOVE_GROIN = 0.05;

/** Follows an arm in from its fingertips until it widens into the chest. */
function armOf(solid: Solid, mid: number, side: 1 | -1, top: number): { shoulder: [number, number]; elbow: [number, number]; wrist: [number, number] } {
  const v = new Vector3();
  let tip = -1;
  let out = 0;
  for (let i = 0; i < solid.inside.length; i++) if (solid.inside[i]) {
    const x = (solid.centre(i, v).x - mid) * side;
    if (x > out) { out = x; tip = i; }
  }
  const from = solid.distances([tip]);
  const band = solid.cell * 2;
  const bands: { n: number; x: number; y: number }[] = [];
  for (let i = 0; i < from.length; i++) if (from[i]! < Infinity) {
    const b = (bands[Math.floor(from[i]! / band)] ??= { n: 0, x: 0, y: 0 });
    solid.centre(i, v);
    b.n++;
    b.x += v.x;
    b.y += v.y;
  }
  const at = (d: number): [number, number] => {
    const b = bands[Math.min(Math.round(d / band), bands.length - 1)]!;
    return [b.x / b.n, b.y / b.n];
  };
  const early = bands.slice(Math.round((top * 0.1) / band), Math.round((top * 0.25) / band)).map((b) => b.n).sort((a, b) => a - b);
  const usual = early[early.length >> 1] ?? 1;
  let armpit = Math.round((top * 0.2) / band);
  while (armpit < bands.length - 1 && bands[armpit]!.n < usual * 2) armpit++;
  const long = armpit * band;
  return { shoulder: at(long), elbow: at(long * 0.64), wrist: at(long * 0.27) };
}

/** Every joint's place, by the name the library's own skeleton gives it, and the ends of the last bones. */
export interface Joints {
  readonly at: ReadonlyMap<string, Vector3>;
  readonly crown: Vector3;
  readonly fingertip: Readonly<Record<"l" | "r", Vector3>>;
  readonly toe: Readonly<Record<"l" | "r", Vector3>>;
}

/** Works out all the joints from the marks. How deep each one lies is read from the body. */
export function jointsFrom(solid: Solid, marks: Marks): Joints {
  const top = solid.from.y + (solid.ny - 1) * solid.cell;
  const at = new Map<string, Vector3>([["root", new Vector3()]]);
  const put = (name: string, x: number, y: number, z = solid.depthAt(x, y)) => { const v = new Vector3(x, y, z); at.set(name, v); return v; };
  const place = (m: Mark) => { const [x, y] = marks[m]; return new Vector3(x, y, solid.depthAt(x, y)); };
  const mid = marks.neck[0];
  const hip = marks.groin[1] + top * HIP_ABOVE_GROIN;
  const shoulder = (marks.shoulder_l[1] + marks.shoulder_r[1]) / 2;
  const head = put("Head", mid, marks.neck[1]);
  const base = shoulder + (head.y - shoulder) * 0.37;
  const pelvis = put("pelvis", marks.groin[0], hip - top * 0.008);
  [0.235, 0.45, 0.697].forEach((t, n) => put(`spine_0${n + 1}`, pelvis.x + (mid - pelvis.x) * t, pelvis.y + (base - pelvis.y) * t));
  put("neck_01", mid, base);

  const v = new Vector3();
  const fingertip = {} as Record<"l" | "r", Vector3>;
  const toe = {} as Record<"l" | "r", Vector3>;
  for (const [s, sign] of [["l", 1], ["r", -1]] as const) {
    const arm = place(`shoulder_${s}`);
    const elbow = place(`elbow_${s}`);
    const wrist = place(`wrist_${s}`);
    at.set(`clavicle_${s}`, new Vector3(mid + (arm.x - mid) * 0.1, base - (base - at.get("spine_03")!.y) * 0.17, arm.z));
    at.set(`upperarm_${s}`, arm);
    at.set(`lowerarm_${s}`, elbow);
    at.set(`hand_${s}`, wrist);
    // The fingertips are what lies farthest beyond the wrist.
    const away = v.subVectors(wrist, elbow).normalize().clone();
    const tip = wrist.clone().addScaledVector(away, top * 0.02);
    let far = 0;
    for (let i = 0; i < solid.inside.length; i++) if (solid.inside[i]) {
      solid.centre(i, v).sub(wrist);
      const along = v.dot(away);
      if (along > far && v.addScaledVector(away, -along).length() < top * 0.09 && along < top * 0.2) { far = along; solid.centre(i, tip); }
    }
    fingertip[s] = tip;
    [0.52, 0.7, 0.86].forEach((t, n) => at.set(`middle_0${n + 1}_${s}`, wrist.clone().lerp(tip, t)));

    const knee = place(`knee_${s}`);
    const ankle = place(`ankle_${s}`);
    const thigh = slice(solid, marks.groin[1] - top * 0.03).map((p) => (sign > 0 ? { from: Math.max(p.from, mid), to: p.to } : { from: p.from, to: Math.min(p.to, mid) })).filter((p) => p.to - p.from > solid.cell * 2)
      .sort((a, b) => Math.abs((a.from + a.to) / 2 - knee.x) - Math.abs((b.from + b.to) / 2 - knee.x))[0];
    const out = thigh ? (thigh.from + thigh.to) / 2 : knee.x;
    put(`thigh_${s}`, Math.abs(out - mid) < top * 0.15 ? out : knee.x, hip);
    at.set(`calf_${s}`, knee);
    at.set(`foot_${s}`, ankle);
    const end = new Vector3(ankle.x, 0, ankle.z + top * 0.02);
    for (let i = 0; i < solid.inside.length; i++) if (solid.inside[i]) {
      solid.centre(i, v);
      if (v.y < ankle.y && (v.x - mid) * sign > 0 && Math.abs(v.x - ankle.x) < top * 0.08 && v.z > end.z) end.copy(v);
    }
    end.y = top * 0.008;
    toe[s] = end;
    at.set(`ball_${s}`, new Vector3(ankle.x + (end.x - ankle.x) * 0.66, end.y, ankle.z + (end.z - ankle.z) * 0.66));
  }
  return { at, crown: new Vector3(mid, top, head.z), fingertip, toe };
}

/** Each bone after the one it hangs from, and the joint it points to or, for the last one, away from. */
const BONES: readonly (readonly [name: string, parent: string | null, aim: string | null])[] = [
  ["root", null, null], ["pelvis", "root", "spine_01"], ["spine_01", "pelvis", "spine_02"], ["spine_02", "spine_01", "spine_03"], ["spine_03", "spine_02", "neck_01"],
  ["neck_01", "spine_03", null], ["Head", "neck_01", null],
  ...["l", "r"].flatMap((s) => ([
    ["clavicle", "spine_03", null], ["upperarm", "clavicle", "lowerarm"], ["lowerarm", "upperarm", "hand"], ["hand", "lowerarm", "middle_01"],
    ["middle_01", "hand", "middle_02"], ["middle_02", "middle_01", "middle_03"], ["middle_03", "middle_02", "middle_02"],
    ["thigh", "pelvis", "calf"], ["calf", "thigh", "foot"], ["foot", "calf", null], ["ball", "foot", null],
  ] as const).map(([n, p, a]) => [`${n}_${s}`, p === "spine_03" || p === "pelvis" ? p : `${p}_${s}`, a && `${a}_${s}`] as const)),
];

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
  const reach = Math.min(...(["l", "r"] as const).map((s) => Math.abs(need(`upperarm_${s}`).x - need("neck_01").x)));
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
  for (const s of ["l", "r"] as const) {
    line("pelvis", need("pelvis"), need(`thigh_${s}`), 0, 0.7);
    line(`clavicle_${s}`, need(`clavicle_${s}`), need(`upperarm_${s}`), 0, 0.85);
    for (const [bone, next] of [["upperarm", "lowerarm"], ["lowerarm", "hand"], ["hand", "middle_01"], ["middle_01", "middle_02"], ["middle_02", "middle_03"], ["thigh", "calf"], ["calf", "foot"], ["foot", "ball"]] as const)
      line(`${bone}_${s}`, need(`${bone}_${s}`), need(`${next}_${s}`));
    line(`middle_03_${s}`, need(`middle_03_${s}`), joints.fingertip[s]);
    line(`ball_${s}`, need(`ball_${s}`), joints.toe[s]);
  }
  return seeds;
}

/**
 * Builds the character: a skeleton through the joints, turned the way the library's own skeleton is,
 * and the skin bound to it. How much a bone holds a point falls with the way to it through the body,
 * so a hand beside a hip is not pulled by it.
 */
export async function giveSkeleton(skins: readonly Skin[], solid: Solid, joints: Joints, like: Rig, progress: (done: number) => Promise<void> | void = () => {}): Promise<Group> {
  const rest = new Pose(like);
  const bones = new Map<string, Bone>();
  const world = new Map<string, Quaternion>();
  for (const [name, parent, aim] of BONES) {
    const bone = new Bone();
    bone.name = name;
    const i = like.need(name);
    const turn = rest.getWorldRot(i);
    if (aim) {
      const was = rest.getWorldPos(like.need(aim)).sub(rest.getWorldPos(i)).normalize();
      turn.premultiply(new Quaternion().setFromUnitVectors(was, joints.at.get(aim)!.clone().sub(joints.at.get(name)!).normalize())).normalize();
    }
    world.set(name, turn);
    const up = parent ? world.get(parent)!.clone().invert() : new Quaternion();
    bone.quaternion.copy(up).multiply(turn);
    bone.position.copy(joints.at.get(name)!).sub(parent ? joints.at.get(parent)! : new Vector3()).applyQuaternion(up);
    if (parent) bones.get(parent)!.add(bone);
    bones.set(name, bone);
  }
  const model = new Group();
  model.name = "Character";
  model.add(bones.get("root")!);
  model.updateMatrixWorld(true);
  const list = [...bones.values()];
  const skeleton = new Skeleton(list);
  const holds = await hold(skins, solid, seedsOf(solid, joints), BONES.map(([n]) => n), progress);
  skins.forEach((skin, n) => {
    const geometry = skin.geometry.clone().setAttribute("skinIndex", new BufferAttribute(holds[n]!.index, 4)).setAttribute("skinWeight", new BufferAttribute(holds[n]!.weight, 4));
    const mesh = new SkinnedMesh(geometry, skin.material);
    mesh.name = skin.name;
    model.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(skeleton);
  });
  return model;
}

async function hold(skins: readonly Skin[], solid: Solid, seeds: ReadonlyMap<string, number[]>, names: readonly string[], progress: (done: number) => Promise<void> | void): Promise<{ index: Uint16Array; weight: Float32Array }[]> {
  // Points in the same place are held the same way, so seams between surfaces stay shut.
  const seen = new Map<string, number>();
  const points: number[] = [];
  const same = skins.map(({ geometry }) => {
    const p = geometry.getAttribute("position").array;
    return Int32Array.from({ length: p.length / 3 }, (_, i) => {
      const key = `${Math.round(p[i * 3]! * 5000)},${Math.round(p[i * 3 + 1]! * 5000)},${Math.round(p[i * 3 + 2]! * 5000)}`;
      let at = seen.get(key);
      if (at === undefined) { at = points.length / 3; seen.set(key, at); points.push(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!); }
      return at;
    });
  });
  const count = points.length / 3;
  const many = names.length;
  let grip = new Float32Array(count * many);
  for (const [b, name] of names.entries()) {
    const from = seeds.get(name);
    if (from) {
      const way = solid.distances(from);
      for (let i = 0; i < count; i++) {
        const d = solid.blend(way, points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!) + solid.cell;
        grip[i * many + b] = Number.isFinite(d) ? d ** -4 : 0;
      }
    }
    await progress((b + 1) / many);
  }
  const even = () => {
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let b = 0; b < many; b++) sum += grip[i * many + b]!;
      for (let b = 0; b < many; b++) grip[i * many + b]! /= sum || 1;
    }
  };
  even();
  // Points close together share a little, which takes the steps of the cells out.
  const p = (i: number, k: number) => points[i * 3 + k]!;
  for (let round = 0; round < 2; round++) {
    const next = grip.slice();
    const n = new Float32Array(count).fill(1);
    skins.forEach(({ geometry }, k) => {
      const corners = geometry.index!.array;
      for (let t = 0; t < corners.length; t++) {
        const [a, b] = [same[k]![corners[t]!]!, same[k]![corners[t % 3 === 2 ? t - 2 : t + 1]!]!];
        if (a === b) continue;
        const near = Math.exp(-(((p(a, 0) - p(b, 0)) ** 2 + (p(a, 1) - p(b, 1)) ** 2 + (p(a, 2) - p(b, 2)) ** 2) / (4 * solid.cell ** 2)));
        if (near < 0.01) continue;
        n[a]! += near;
        n[b]! += near;
        for (let w = 0; w < many; w++) { next[a * many + w]! += near * grip[b * many + w]!; next[b * many + w]! += near * grip[a * many + w]!; }
      }
    });
    for (let i = 0; i < count; i++) for (let w = 0; w < many; w++) next[i * many + w]! /= n[i]!;
    grip = next;
  }
  const best = new Uint16Array(count * 4);
  const share = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const top = Array.from({ length: many }, (_, b) => b).sort((a, b) => grip[i * many + b]! - grip[i * many + a]!).slice(0, 4);
    const kept = top.map((b) => (grip[i * many + b]! > 0.02 ? grip[i * many + b]! : 0));
    const sum = kept.reduce((a, b) => a + b, 0);
    top.forEach((b, k) => { best[i * 4 + k] = kept[k] ? b : 0; share[i * 4 + k] = kept[k]! / sum; });
  }
  return same.map((ids) => {
    const index = new Uint16Array(ids.length * 4);
    const weight = new Float32Array(ids.length * 4);
    ids.forEach((id, i) => { index.set(best.subarray(id * 4, id * 4 + 4), i * 4); weight.set(share.subarray(id * 4, id * 4 + 4), i * 4); });
    return { index, weight };
  });
}
