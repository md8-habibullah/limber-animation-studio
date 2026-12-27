import "./files";
import { Box3, BoxGeometry, CylinderGeometry, Group, Mesh, type Object3D, Quaternion, type SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { NeedsSkeleton, readModelFile } from "../src/core/import";
import { sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { retarget } from "../src/core/retarget";
import { type RigSource, readRig } from "../src/core/rig";
import { facesBack, giveSkeleton, guessMarks, guessStand, type Joints, jointsFrom, type Skin, skinsOf, solidOf } from "../src/labs/autorig";
import { Solid } from "../src/labs/solid";
import { loadCharacter, loadLibrary } from "./load";

const library = loadLibrary();
const solidFrom = (...parts: BoxGeometry[]) => {
  const model = new Group().add(...parts.map((g) => new Mesh(g)));
  const height = new Box3().setFromObject(model).getSize(new Vector3()).y;
  return solidOf(skinsOf(model, { tip: 0, round: 0, height }), height);
};
const litres = (s: Solid) => s.inside.reduce((a, b) => a + b, 0) * s.cell ** 3 * 1000;

/** The mannequin with its arms lowered by some degrees, and where its joints then are. */
async function posed(name: string, drop: number): Promise<{ model: Object3D; source: RigSource; rest: Pose; top: number; shift: Vector3 }> {
  const model = await loadCharacter(name);
  const source = readRig(model);
  const rest = new Pose(source.rig);
  for (const [s, k] of [["l", -1], ["r", 1]] as const) {
    const b = source.rig.need(`upperarm_${s}`);
    rest.setWorldRot(b, rest.getWorldRot(b).premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (k * drop * Math.PI) / 180)));
  }
  rest.applyTo(source);
  model.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model, true);
  return { model, source, rest, top: box.max.y - box.min.y, shift: new Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2) };
}

describe("filling a body", () => {
  it("fills a closed box to its size", () => {
    expect(litres(solidFrom(new BoxGeometry(0.4, 1, 0.3)))).toBeGreaterThan(118);
    expect(litres(solidFrom(new BoxGeometry(0.4, 1, 0.3)))).toBeLessThan(135);
  });
  it("fills clothes that are open at one end, but not the space between two legs", () => {
    const tube = new CylinderGeometry(0.2, 0.2, 1, 40, 1, true) as unknown as BoxGeometry;
    const lid = new CylinderGeometry(0.2, 0.2, 0.01, 40).translate(0, 0.5, 0) as unknown as BoxGeometry;
    expect(litres(solidFrom(tube, lid))).toBeGreaterThan(115);
    const legs = [-0.2, 0.2].map((x) => new BoxGeometry(0.2, 1, 0.2).translate(x, 0, 0));
    expect(litres(solidFrom(...legs, new BoxGeometry(0.6, 0.1, 0.2).translate(0, 0.5, 0)))).toBeLessThan(100);
  });
  it("ties a loose piece on, so every cell can be reached", () => {
    const solid = solidFrom(new BoxGeometry(0.3, 1, 0.3), new BoxGeometry(0.05, 0.05, 0.05).translate(0.4, 0.2, 0));
    const way = solid.distances([solid.index(0, 0.5, 0)]);
    solid.inside.forEach((on, i) => { if (on && !Number.isFinite(way[i]!)) throw new Error("A cell was left out."); });
    expect(way[solid.index(0.4, 0.7, 0)]).toBeGreaterThan(0.35);
  });
});

describe("finding the joints", () => {
  it.each([["mannequin", 0], ["mannequin", 45], ["mannequin-f", 0], ["mannequin-f", 45]] as const)("guesses them on %s with its arms lowered %i degrees", async (name, drop) => {
    const { model, source, rest, top, shift } = await posed(name, drop);
    const solid = solidOf(skinsOf(model, { tip: 0, round: 0, height: top }), top);
    const { at } = jointsFrom(solid, guessMarks(solid));
    for (const joint of ["pelvis", "spine_02", "Head", ...["l", "r"].flatMap((s) => ["upperarm", "lowerarm", "hand", "thigh", "calf", "foot"].map((p) => `${p}_${s}`))])
      expect(at.get(joint)!.distanceTo(rest.getWorldPos(source.rig.need(joint)).sub(shift)), joint).toBeLessThan(0.075);
  });

  it("stands up a model that lies down, looks aside or is in centimetres", async () => {
    for (const turn of [[0, 1], [0, 2], [0, 3], [1, 0], [1, 2]] as const) {
      const { model, top } = await posed("mannequin", 0);
      const file = new Group().add(model);
      model.rotation.set((turn[0] * Math.PI) / 2, (turn[1] * Math.PI) / 2, 0);
      file.scale.setScalar(100);
      let stand = guessStand(file);
      expect(stand.height).toBeCloseTo(top, 2);
      const look = () => { const solid = solidOf(skinsOf(file, stand), stand.height); return { solid, marks: guessMarks(solid) }; };
      let seen = look();
      if (facesBack(seen.solid, seen.marks)) { stand = { ...stand, round: (stand.round + 2) % 4 }; seen = look(); }
      const { toe, at } = jointsFrom(seen.solid, seen.marks);
      expect(toe.l.z - at.get("foot_l")!.z, `turned ${turn}`).toBeGreaterThan(0.1);
      expect(at.get("Head")!.y, `turned ${turn}`).toBeGreaterThan(1.5);
    }
  }, 20_000);
});

describe("binding the skin", () => {
  it.each(["mannequin", "mannequin-f"])("moves the skin of %s as its own maker's binding does", async (name) => {
    const { model, source, rest, top, shift } = await posed(name, 0);
    const skins: Skin[] = skinsOf(model, { tip: 0, round: 0, height: top });
    const solid = solidOf(skins, top);
    const guess = jointsFrom(solid, guessMarks(solid));
    const joints: Joints = { ...guess, at: new Map([...guess.at.keys()].map((n) => [n, rest.getWorldPos(source.rig.need(n)).sub(shift)])) };
    const made = await giveSkeleton(skins, solid, joints, library.rig);
    const mine = readRig(made);
    // The two are cut into points differently, so points are paired by where they rest.
    const key = (p: Vector3) => p.toArray().map((x) => Math.round(x * 2000)).join();
    const each = (m: Object3D, visit: (mesh: SkinnedMesh, i: number, at: Vector3) => void) => m.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (mesh.isSkinnedMesh) for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) visit(mesh, i, mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
    });
    const old = new Map<string, () => Vector3>();
    each(model, (m, i, at) => old.set(key(at.sub(shift)), () => m.getVertexPosition(i, new Vector3()).applyMatrix4(m.matrixWorld)));
    const pairs: (() => number)[] = [];
    each(made, (m, i, at) => {
      const was = old.get(key(at));
      if (was) pairs.push(() => m.getVertexPosition(i, new Vector3()).applyMatrix4(m.matrixWorld).add(shift).distanceTo(was()));
    });
    expect(pairs.length).toBeGreaterThan(8000);
    for (const clip of ["Punch_Cross", "Sitting_Idle_Loop", "Jump_Start"]) {
      const motion = retarget(library.read(clip), library.rig, source.rig);
      const his = sampleMotion(motion, motion.frames * 0.4, new Pose(source.rig));
      his.applyTo(source);
      const pose = new Pose(mine.rig);
      mine.rig.bones.forEach((b, i) => {
        const j = source.rig.need(b.name);
        pose.rot.set(his.rot.subarray(j * 4, j * 4 + 4), i * 4);
        if (i) pose.pos.set(his.pos.subarray(j * 3, j * 3 + 3), i * 3);
      });
      pose.update().applyTo(mine);
      model.updateMatrixWorld(true);
      made.updateMatrixWorld(true);
      const off = pairs.map((p) => p()).sort((a, b) => a - b);
      expect(off.reduce((a, b) => a + b, 0) / off.length, clip).toBeLessThan(0.02);
      expect(off[Math.floor(off.length * 0.95)]!, clip).toBeLessThan(0.07);
    }
  }, 20_000);

  it("turns a statue into a character that is saved, opened and animated like any other", async () => {
    const { model, top } = await posed("mannequin-f", 45);
    const statue = new Group();
    for (const s of skinsOf(model, { tip: 0, round: 0, height: top })) statue.add(new Mesh(s.geometry, s.material));
    const skins = skinsOf(statue, { tip: 0, round: 0, height: 1.2 });
    const solid = solidOf(skins, 1.2);
    const made = await giveSkeleton(skins, solid, jointsFrom(solid, guessMarks(solid)), library.rig);
    const bytes = await exportGlb(made, readRig(made), [], { mesh: true });
    const back = await readModelFile(new Blob([bytes as BlobPart]), "statue.glb");
    expect(back.hasMesh).toBe(true);
    const { rig } = back.source;
    const body = new Humanoid(rig);
    const walk = retarget(library.read("Walk_Loop"), library.rig, rig);
    const pose = new Pose(rig);
    const sole = pose.getWorldPos(body.need("foot_l")).y;
    let low = Infinity;
    for (let f = 0; f < walk.frames; f++) {
      sampleMotion(walk, f, pose);
      low = Math.min(low, pose.getWorldPos(body.need("foot_l")).y, pose.getWorldPos(body.need("foot_r")).y);
      expect(pose.getWorldPos(body.need("head")).y).toBeGreaterThan(0.9);
    }
    expect(Math.abs(low - sole)).toBeLessThan(0.03);
  });

  it("says when a file has no skeleton, and hands over what it shows", async () => {
    const file = new Blob(["v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"]);
    await expect(readModelFile(file, "statue.obj")).rejects.toBeInstanceOf(NeedsSkeleton);
    await expect(readModelFile(file, "statue.stl")).rejects.toThrow("not a GLB, FBX or OBJ");
  });
});
