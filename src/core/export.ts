import { FBXExporter } from "@comfyorg/fbx-exporter-three";
import {
  type AnimationClip, type Bone, type BufferAttribute, type BufferGeometry, Float32BufferAttribute, type InterleavedBufferAttribute, Matrix4, type Mesh, type Object3D, Quaternion, Skeleton, type SkinnedMesh, Vector3, VectorKeyframeTrack,
} from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { clone as cloneModel } from "three/addons/utils/SkeletonUtils.js";
import { packGlb } from "./glb";
import { clipFromMotion, type Motion } from "./motion";
import { Pose } from "./pose";
import { readRig, type RigSource } from "./rig";

const CENTIMETRES = 100;

/** A copy of the model in a pose, the resting one if none is given, whatever the view is playing. */
export function copyIn(model: Object3D, source: RigSource, withMesh: boolean, pose = new Pose(source.rig)): Object3D {
  const shown = source.objects.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone() }));
  pose.applyTo(source);
  const copy = cloneModel(model);
  for (const { o, p, q } of shown) {
    o.position.copy(p);
    o.quaternion.copy(q);
  }
  if (!withMesh) {
    const meshes: Object3D[] = [];
    copy.traverse((o) => (o as SkinnedMesh).isMesh && meshes.push(o));
    for (const m of meshes) m.removeFromParent();
  }
  // three.js's FBX reader puts an unmoving copy inside any bone that two bodies share. One is enough.
  const twins = new Map<Object3D, Object3D>();
  copy.traverse((o) => { if ((o as Bone).isBone && (o.parent as Bone | null)?.isBone && o.parent!.name === o.name) twins.set(o, twins.get(o.parent!) ?? o.parent!); });
  if (twins.size) {
    copy.traverse((o) => { const { skeleton } = o as SkinnedMesh; if (skeleton) skeleton.bones = skeleton.bones.map((b) => (twins.get(b) ?? b) as Bone); });
    for (const [twin, bone] of twins) { for (const c of [...twin.children]) if (!twins.has(c)) bone.add(c); twin.removeFromParent(); }
  }
  copy.updateMatrixWorld(true);
  return copy;
}

/** Moves the points of a body, and with them its normals and face shapes. Packed numbers are unpacked, since they only reach from -1 to 1. */
function moved(geometry: BufferGeometry, by: Matrix4): BufferGeometry {
  const out = geometry.clone();
  const loose = (a: BufferAttribute | InterleavedBufferAttribute) => {
    const { count, itemSize } = a;
    const all = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) all[i * itemSize + k] = a.getComponent(i, k);
    return new Float32BufferAttribute(all, itemSize);
  };
  for (const name of ["position", "normal", "tangent"]) { const a = out.getAttribute(name); if (a) out.setAttribute(name, loose(a)); }
  const shapes = out.morphAttributes.position?.map(loose);
  out.applyMatrix4(by);
  if (shapes) {
    // A shape holds how far each point goes, or where it ends up.
    const way = out.morphTargetsRelative ? by.clone().setPosition(0, 0, 0) : by;
    for (const a of shapes) a.applyMatrix4(way);
    out.morphAttributes.position = shapes;
  }
  return out;
}

/**
 * Files put scaled nodes above the bones, count in other units, and place a body anywhere, since the
 * viewer ignores its place. An FBX is read without such allowances: engines take every node as it is.
 * So the copy gets bones without scale, and bodies that stand where they are seen, all in centimetres,
 * which is what engines expect of an FBX.
 */
function plain(copy: Object3D): void {
  copy.updateMatrixWorld(true);
  const rigid = (m: Matrix4) => { const [p, q] = [new Vector3(), new Quaternion()]; m.decompose(p, q, new Vector3()); return new Matrix4().compose(p, q, new Vector3(1, 1, 1)); };
  const nodes: Object3D[] = [];
  copy.traverse((o) => nodes.push(o));
  const isSkin = (o: Object3D): o is SkinnedMesh => Boolean((o as SkinnedMesh).isSkinnedMesh);
  const was = new Map(nodes.map((o) => [o, o.matrixWorld.clone()]));
  // Only a mirrored thing keeps its scale, since its surface would turn inside out without it.
  const now = new Map(nodes.map((o) => [o, isSkin(o) ? new Matrix4() : (o as Mesh).isMesh && was.get(o)!.determinant() < 0 ? was.get(o)!.clone() : rigid(was.get(o)!)]));
  const done = new Map<string, BufferGeometry>();
  for (const o of nodes) {
    const mesh = o as Mesh;
    if (isSkin(o)) {
      const { bones, boneInverses } = o.skeleton;
      // Each bone lost its scale, so what goes with it has to make up for that.
      const inverses = bones.map((b, i) => (now.has(b) ? now.get(b)!.clone().invert().multiply(was.get(b)!).multiply(boneInverses[i]!) : boneInverses[i]!.clone()));
      // The points may count in other units than the bones, as those read from an FBX do. That goes into the points too.
      const sizes = inverses.map((m) => Math.cbrt(Math.abs(m.determinant()))).filter((s) => s > 0).sort((a, b) => a - b);
      const size = sizes[sizes.length >> 1] ?? 1;
      for (const m of inverses) { m.scale(new Vector3().setScalar(1 / size)); for (const e of [12, 13, 14]) m.elements[e]! *= CENTIMETRES; }
      o.geometry = moved(o.geometry, o.bindMatrix.clone().premultiply(new Matrix4().makeScale(CENTIMETRES * size, CENTIMETRES * size, CENTIMETRES * size)));
      o.bindMode = "attached";
      o.bind(new Skeleton(bones, inverses), new Matrix4());
    } else if (mesh.isMesh) {
      const size = new Vector3().setFromMatrixScale(now.get(o)!.clone().invert().multiply(was.get(o)!)).multiplyScalar(CENTIMETRES);
      const kind = `${mesh.geometry.uuid} ${size.toArray().map((v) => v.toPrecision(6)).join(" ")}`;
      if (!done.has(kind)) done.set(kind, moved(mesh.geometry, new Matrix4().makeScale(size.x, size.y, size.z)));
      mesh.geometry = done.get(kind)!;
    }
  }
  for (const o of nodes) if (isSkin(o) && o !== copy) copy.add(o);
  for (const o of nodes) {
    const above = o === copy ? null : now.get(o.parent!)!;
    const m = above ? above.clone().invert().multiply(now.get(o)!) : now.get(o)!;
    m.decompose(o.position, o.quaternion, o.scale);
    o.position.multiplyScalar(CENTIMETRES);
  }
  copy.updateMatrixWorld(true);
}

export interface ExportOptions {
  /** Off: the skeleton and animations alone. */
  readonly mesh: boolean;
  /** What the bones are called in the file, in the order of the rig. As they are if left out. */
  readonly names?: readonly string[] | undefined;
}

/** Gives the bones of a copy their names in the file. Animations find them by id, since a name may hold signs three.js cannot look for. */
function named(copy: Object3D, names: readonly string[]): (clip: AnimationClip) => AnimationClip {
  const { objects } = readRig(copy);
  const ids = new Map(objects.map((o) => [o.name, o.uuid]));
  copy.traverse((o) => { if ((o as Mesh).isMesh && !ids.has(o.name)) ids.set(o.name, o.uuid); });
  objects.forEach((o, i) => { o.name = names[i]!; });
  return (clip) => { for (const t of clip.tracks) { const dot = t.name.lastIndexOf("."); t.name = (ids.get(t.name.slice(0, dot)) ?? t.name.slice(0, dot)) + t.name.slice(dot); } return clip; };
}

export async function exportGlb(model: Object3D, source: RigSource, motions: readonly Motion[], options: ExportOptions): Promise<Uint8Array> {
  const copy = copyIn(model, source, options.mesh);
  const call = options.names && named(copy, options.names);
  // Without a body there is nothing that could show the face.
  const animations = motions.map((m) => clipFromMotion(options.mesh ? m : { ...m, face: undefined }, source)).map((c) => call?.(c) ?? c);
  const file = new Uint8Array((await new GLTFExporter().parseAsync(copy, { binary: true, animations, onlyVisible: false })) as ArrayBuffer);
  return options.mesh ? file : withSkin(file, copy);
}

/** Programs only take nodes for bones when a skin says so. Without a body there is none, so one is added that nothing uses. */
function withSkin(file: Uint8Array, copy: Object3D): Uint8Array {
  const view = new DataView(file.buffer, file.byteOffset);
  const long = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + long))) as { nodes?: { name?: string }[]; skins?: object[]; accessors?: object[]; bufferViews?: object[]; buffers?: { byteLength: number }[] };
  const { objects } = readRig(copy);
  const joints = objects.map((o) => json.nodes?.findIndex((n) => n.name === o.name) ?? -1);
  if (json.skins?.length || joints.includes(-1)) return file;
  const old = 28 + long <= file.length ? file.subarray(28 + long) : new Uint8Array();
  const binds = new Float32Array(objects.length * 16);
  objects.forEach((o, i) => o.matrixWorld.clone().invert().toArray(binds, i * 16));
  const bin = new Uint8Array(old.length + binds.byteLength);
  bin.set(old);
  bin.set(new Uint8Array(binds.buffer), old.length);
  const views = (json.bufferViews ??= []).push({ buffer: 0, byteOffset: old.length, byteLength: binds.byteLength }) - 1;
  const inverse = (json.accessors ??= []).push({ bufferView: views, componentType: 5126, count: objects.length, type: "MAT4" }) - 1;
  json.skins = [{ name: "Skeleton", joints, inverseBindMatrices: inverse }];
  json.buffers = [{ byteLength: bin.length }];
  return packGlb(json, bin);
}

export async function exportFbx(model: Object3D, source: RigSource, motions: readonly Motion[], options: ExportOptions): Promise<Uint8Array> {
  const copy = copyIn(model, source, options.mesh);
  plain(copy);
  // The bones hang differently now, so their values are worked out for the copy.
  const own = readRig(copy);
  const call = options.names && named(copy, options.names);
  const animations = motions.map((m): AnimationClip => {
    const clip = clipFromMotion(m, own);
    clip.tracks = clip.tracks.map((t) =>
      t.name.endsWith(".position") ? new VectorKeyframeTrack(t.name, t.times, t.values.map((v) => v * CENTIMETRES)) : t);
    return call?.(clip) ?? clip;
  });
  return new FBXExporter().parseAsync(copy, {
    // The exporter counts "forward" as the way a viewer looks, so this is a body that faces +Z, as in files from Mixamo and Maya.
    axisUp: "Y", axisForward: "-Z", unitScale: 1, fps: motions[0]?.fps ?? 30, animations, creator: "Limber",
  });
}
