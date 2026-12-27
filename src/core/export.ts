import { FBXExporter } from "@comfyorg/fbx-exporter-three";
import { type AnimationClip, type BufferGeometry, type Object3D, type SkinnedMesh, VectorKeyframeTrack } from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { clone as cloneModel } from "three/addons/utils/SkeletonUtils.js";
import { clipFromMotion, type Motion } from "./motion";
import { Pose } from "./pose";
import type { RigSource } from "./rig";

const CENTIMETRES = 100;

/** A copy of the model standing in its rest pose, whatever the view is playing. */
function restCopy(model: Object3D, source: RigSource, withMesh: boolean): Object3D {
  const shown = source.objects.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone() }));
  new Pose(source.rig).applyTo(source);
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
  copy.updateMatrixWorld(true);
  return copy;
}

/** Game engines read FBX lengths as centimetres, so the copy is resized instead of declaring metres. */
function toCentimetres(copy: Object3D): void {
  const resized = new Map<BufferGeometry, BufferGeometry>();
  const skeletons = new Set<SkinnedMesh["skeleton"]>();
  copy.traverse((o) => {
    o.position.multiplyScalar(CENTIMETRES);
    const mesh = o as SkinnedMesh;
    if (!mesh.isMesh) return;
    if (!resized.has(mesh.geometry)) resized.set(mesh.geometry, mesh.geometry.clone().scale(CENTIMETRES, CENTIMETRES, CENTIMETRES));
    mesh.geometry = resized.get(mesh.geometry)!;
    if (!mesh.isSkinnedMesh) return;
    for (const m of [mesh.bindMatrix, mesh.bindMatrixInverse]) for (const e of [12, 13, 14]) m.elements[e]! *= CENTIMETRES;
    skeletons.add(mesh.skeleton);
  });
  const done = new Set<object>();
  for (const s of skeletons)
    s.boneInverses = s.boneInverses.map((m) => {
      if (done.has(m)) return m;
      const next = m.clone();
      for (const e of [12, 13, 14]) next.elements[e]! *= CENTIMETRES;
      done.add(next);
      return next;
    });
  copy.updateMatrixWorld(true);
}

export interface ExportOptions {
  /** Off: the skeleton and animations alone. */
  readonly mesh: boolean;
}

export async function exportGlb(model: Object3D, source: RigSource, motions: readonly Motion[], options: ExportOptions): Promise<Uint8Array> {
  const copy = restCopy(model, source, options.mesh);
  const animations = motions.map((m) => clipFromMotion(m, source));
  const file = await new GLTFExporter().parseAsync(copy, { binary: true, animations, onlyVisible: false });
  return new Uint8Array(file as ArrayBuffer);
}

export async function exportFbx(model: Object3D, source: RigSource, motions: readonly Motion[], options: ExportOptions): Promise<Uint8Array> {
  const copy = restCopy(model, source, options.mesh);
  toCentimetres(copy);
  const animations = motions.map((m): AnimationClip => {
    const clip = clipFromMotion(m, source);
    clip.tracks = clip.tracks.map((t) =>
      t.name.endsWith(".position") ? new VectorKeyframeTrack(t.name, t.times, t.values.map((v) => v * CENTIMETRES)) : t);
    return clip;
  });
  return new FBXExporter().parseAsync(copy, {
    axisUp: "Y", axisForward: "Z", unitScale: 1, fps: motions[0]?.fps ?? 30, animations, creator: "Limber",
  });
}
