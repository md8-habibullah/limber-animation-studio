import { Group, Mesh, type SkinnedMesh, Vector3 } from "three";
import { expect, it } from "vitest";
import { Humanoid } from "../src/core/humanoid";
import { sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { readRig } from "../src/core/rig";
import { ANIMALS, type AnimalShape, buildAnimal, type GaitId, gaitMotion, joints, NATURAL } from "../src/labs/animals";
import { findBeast, giveBeastSkeleton, standBeast } from "../src/labs/beast";
import { skinsOf, solidOf, surfaceOf } from "../src/labs/skins";

/** An animal without its skeleton, turned some other way. */
function statue(id: string, turn = 0, shape = ANIMALS[id]!): Group {
  const from = buildAnimal(shape);
  const out = new Group();
  from.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) { const g = (o as SkinnedMesh).geometry.clone(); g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight"); out.add(new Mesh(g, (o as SkinnedMesh).material)); } });
  out.rotation.y = (turn * Math.PI) / 2;
  out.updateMatrixWorld(true);
  return out;
}

/** How far the skin is pulled apart at most while it moves, and how deep it goes into the floor, in leg heights. */
function pulled(model: Group, shape: AnimalShape, gait: GaitId): { worst: number; sunk: number } {
  const source = readRig(model);
  const { motion } = gaitMotion(source.rig, shape, { ...NATURAL, gait });
  const pose = new Pose(source.rig);
  let [worst, sunk] = [0, 0];
  for (let f = 0; f < motion.frames; f += 3) {
    sampleMotion(motion, f, pose).applyTo(source);
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const [p, ix] = [mesh.geometry.getAttribute("position"), mesh.geometry.index!];
      const was = Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i));
      const now = was.map((v, i) => mesh.applyBoneTransform(i, v.clone()));
      for (const v of now) sunk = Math.min(sunk, v.y);
      for (let i = 0; i < ix.count; i += 3) for (const [a, b] of [[0, 1], [1, 2]] as const) { const [m, n] = [ix.getX(i + a), ix.getX(i + b)]; worst = Math.max(worst, now[m]!.distanceTo(now[n]!) - was[m]!.distanceTo(was[n]!)); }
    });
  }
  return { worst: +(worst / shape.hip).toFixed(3), sunk: +(sunk / shape.hip).toFixed(3) };
}

for (const id of Object.keys(ANIMALS)) it(`gives a ${id} without bones a skeleton that walks`, async () => {
  const model = statue(id, 1);
  const stand = standBeast(model);
  const skins = skinsOf(model, stand);
  const solid = solidOf(skins, stand.height, 90);
  const found = findBeast(solid, id);
  expect(found.sure).toBe(true);
  const real = joints(ANIMALS[id]!).filter((j) => found.at.has(j.name) && j.name !== "root");
  const shift = real.reduce((s, j) => s + found.at.get(j.name)!.z - j.at.z, 0) / real.length;
  const off = real.map((j) => ({ name: j.name, by: found.at.get(j.name)!.clone().sub(new Vector3(0, 0, shift)).distanceTo(j.at) / ANIMALS[id]!.hip }));
  const mean = off.reduce((s, o) => s + o.by, 0) / off.length;
  expect(mean, off.sort((a, b) => b.by - a.by).slice(0, 5).map((o) => `${o.name} ${o.by.toFixed(2)}`).join(", ")).toBeLessThan(0.04);
  expect(Math.max(...off.map((o) => o.by))).toBeLessThan(0.15);

  const made = await giveBeastSkeleton(skins, surfaceOf(skins), solid, found.at);
  expect(new Humanoid(readRig(made).rig).fourLegged).toBe(true);
  for (const gait of ["walk", "trot", "gallop"] as const) {
    const mine = pulled(made, found.shape, gait);
    expect(mine.worst).toBeLessThan(0.12);
    expect(mine.sunk).toBeGreaterThan(-0.05);
  }
}, 60_000);

/** Shapes of real animals that once were found the wrong way round or without their tail. */
const REAL: Record<string, AnimalShape> = {
  "fox with a thick hanging tail": { ...ANIMALS.dog!, tail: 0.55, tailRise: -50, tailThick: 0.055 },
  "wolf with a low head": { ...ANIMALS.dog!, neckRise: 12, tail: 0.42, tailRise: -62, tailThick: 0.045 },
  "cat with its tail up": { ...ANIMALS.cat!, tailRise: 80 },
  "dog with its tail straight back": { ...ANIMALS.dog!, neckRise: 25, tail: 0.6, tailRise: 5, tailThick: 0.04 },
};
for (const [id, real] of Object.entries(REAL)) it(`sees which end of a ${id} is the front, and its tail`, async () => {
  for (const turn of [0, 1, 2, 3]) {
    const model = statue(id, turn, real);
    const stand = standBeast(model);
    const skins = skinsOf(model, stand);
    const found = findBeast(solidOf(skins, stand.height, 90), id);
    const at = new Map(joints(real).map((j) => [j.name, j.at]));
    expect(found.at.get("head")!.z - found.at.get("pelvis")!.z, `turned ${turn}`).toBeGreaterThan(real.length * 0.8);
    const way = (m: ReadonlyMap<string, Vector3>) => m.get("tail_04")!.clone().sub(m.get("pelvis")!);
    expect(way(found.at).distanceTo(way(at)) / real.hip, `tail, turned ${turn}`).toBeLessThan(0.25);
  }
}, 60_000);
