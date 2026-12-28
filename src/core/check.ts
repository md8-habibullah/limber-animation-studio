import { Box3, type Mesh, type Object3D, type SkinnedMesh, Vector3 } from "three";
import { pieceOf } from "./bundle";
import { copyIn } from "./export";
import { type ReadModel, readModel } from "./import";
import { type Motion, sampleMotion, secondsOf } from "./motion";
import { readName } from "./names";
import { Pose } from "./pose";
import type { Rig, RigSource } from "./rig";

/** The space a body fills as it stands now. Of a very detailed one, some of the points will do. */
export function spaceOf(model: Object3D): Box3 | null {
  model.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  model.traverse((o) => { if ((o as Mesh).isMesh && (o as Mesh).geometry.getAttribute("position")) meshes.push(o as Mesh); });
  const step = Math.ceil(meshes.reduce((n, m) => n + m.geometry.getAttribute("position").count, 0) / 60_000);
  const box = new Box3();
  const p = new Vector3();
  for (const m of meshes) {
    (m as SkinnedMesh).skeleton?.update();
    for (let i = 0; i < m.geometry.getAttribute("position").count; i += step) box.expandByPoint(m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld));
  }
  return box.isEmpty() ? null : box;
}

/** Opens a file that was just written, and says in plain words where it differs from what went into it. */
export async function checkFile(file: Blob, name: string, rig: Rig, motions: readonly Motion[], body?: { readonly model: Object3D; readonly source: RigSource }, names: readonly (string | null)[] = rig.bones.map((b) => b.name)): Promise<string[]> {
  let read: ReadModel;
  const called = names.map((n) => n && readName(n));
  try {
    const parts = rig.parts && Object.fromEntries(Object.entries(rig.parts).flatMap(([part, bone]) => { const n = called[rig.find(bone)]; return n ? [[part, n]] : []; }));
    read = await readModel(pieceOf(name, file), [], { ...(parts && { parts }), empty: true });
  } catch (error) {
    return [`The file could not be opened again: ${error instanceof Error ? error.message : String(error)}`];
  }
  const wrong: string[] = [];
  const there = read.source.rig;
  const pairs = rig.bones.flatMap((b, i) => (called[i] ? [{ name: b.name, from: i, to: there.find(called[i]) }] : []));
  const lost = pairs.filter((p) => p.to < 0);
  if (lost.length) wrong.push(`${lost.length} of ${pairs.length} bones are missing, such as ${lost[0]!.name}.`);
  const got = read.motions();
  const [a, b] = [new Pose(rig), new Pose(there)];
  for (const [n, m] of motions.entries()) {
    const back = got.find((g) => g.name === m.name) ?? (got.length === motions.length ? got[n] : undefined);
    if (!back) { wrong.push(`The animation "${m.name}" is not in the file.`); continue; }
    if (Math.abs(secondsOf(back) - secondsOf(m)) > 1.5 / m.fps) wrong.push(`"${m.name}" is ${secondsOf(back).toFixed(2)} s long in the file, and should be ${secondsOf(m).toFixed(2)} s.`);
    let worst = { by: 0, bone: "", frame: 0 };
    for (const frame of new Set([0, Math.floor((m.frames - 1) / 3), Math.floor(((m.frames - 1) * 2) / 3), m.frames - 1])) {
      sampleMotion({ ...m, loop: false }, frame, a);
      sampleMotion({ ...back, loop: false }, Math.min((frame / m.fps) * back.fps, back.frames - 1), b);
      for (const p of pairs) if (p.to >= 0) { const by = a.getWorldPos(p.from).distanceTo(b.getWorldPos(p.to)); if (by > worst.by) worst = { by, bone: p.name, frame }; }
    }
    if (worst.by > 0.01) wrong.push(`In "${m.name}", ${worst.bone} is ${(worst.by * 100).toFixed(1)} cm from where it should be on frame ${worst.frame}.`);
  }
  const [first] = motions;
  const back = first && (got.find((g) => g.name === first.name) ?? got[0]);
  if (!body || !first || !back || lost.length) return wrong;
  // The bones can be right while the body on them is not. A file may rest in another pose, so they are compared in motion.
  for (const frame of new Set([0, Math.round((first.frames - 1) / 2)])) {
    const pose = sampleMotion({ ...first, loop: false }, frame, new Pose(rig));
    const same = sampleMotion({ ...back, loop: false }, Math.min((frame / first.fps) * back.fps, back.frames - 1), new Pose(there));
    const should = spaceOf(copyIn(body.model, body.source, true, pose));
    if (!should) break;
    const is = read.hasMesh ? spaceOf(copyIn(read.model, read.source, true, same)) : null;
    if (!is) { wrong.push("The body is not in the file."); break; }
    const [tall, seen] = [should, is].map((b) => b.max.y - b.min.y) as [number, number];
    const off = Math.max(should.min.distanceTo(is.min), should.max.distanceTo(is.max));
    if (off <= Math.max(0.01, 0.03 * should.getSize(new Vector3()).length())) continue;
    wrong.push(Math.abs(seen - tall) > 0.05 * tall ? `The body is ${seen.toFixed(2)} m tall in the file, and should be ${tall.toFixed(2)} m.` : `The body is up to ${(off * 100).toFixed(0)} cm from where it should be on frame ${frame} of "${first.name}".`);
    break;
  }
  return wrong;
}
