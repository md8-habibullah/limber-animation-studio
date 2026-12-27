import "./files";
import { Box3, BoxGeometry, type BufferGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, type Object3D, Quaternion, type SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { readModelFile } from "../src/core/import";
import { sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { retarget } from "../src/core/retarget";
import { type RigSource, readRig } from "../src/core/rig";
import { giveSkeleton } from "../src/labs/autorig";
import type { Joints } from "../src/labs/bind";
import { jointsFrom, lookAt, type Marks, withOldMarks } from "../src/labs/joints";
import { carriedBy, skinsOf, solidOf, type Stand, surfaceOf } from "../src/labs/skins";
import type { Solid } from "../src/labs/solid";
import { bodyIn, findStand, hatOff, hatOn } from "../src/labs/stand";
import { stretchAt, stretches } from "../src/labs/tryout";
import { loadCharacter, loadLibrary } from "./load";

const library = loadLibrary();
const solidFrom = (...parts: BoxGeometry[]) => {
  const model = new Group().add(...parts.map((g) => new Mesh(g)));
  const height = new Box3().setFromObject(model).getSize(new Vector3()).y;
  return solidOf(skinsOf(model, { tip: 0, round: 0, height }), height);
};
const litres = (s: Solid) => s.inside.reduce((a, b) => a + b, 0) * s.cell ** 3 * 1000;
const SIDES = ["l", "r"] as const;
const FINGERS = ["thumb", "index", "middle", "ring", "pinky"];

/** The mannequin with its arms lowered by some degrees, and where its joints then are. */
async function posed(name: string, drop: number): Promise<{ model: Object3D; source: RigSource; top: number; joint: (bone: string) => Vector3; shift: Vector3 }> {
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
  const shift = new Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  return { model, source, top: box.max.y - box.min.y, shift, joint: (bone) => rest.getWorldPos(source.rig.need(bone)).sub(shift) };
}
/** Everything that is worked out from a model before its skeleton is built. */
function seen(model: Object3D, stand: Stand) {
  const skins = skinsOf(model, stand);
  const [skin, solid] = [surfaceOf(skins), solidOf(skins, stand.height)];
  const look = lookAt(solid);
  return { skins, skin, solid, look, joints: jointsFrom(solid, skin, look.marks) };
}
const straight = (height: number): Stand => ({ tip: 0, round: 0, height });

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
  it.each([["mannequin", 0], ["mannequin", 45], ["mannequin", 70], ["mannequin-f", 0], ["mannequin-f", 45], ["mannequin-f", 70]] as const)("finds them on %s with its arms lowered %i degrees, and all ten fingers", async (name, drop) => {
    const { model, top, joint } = await posed(name, drop);
    const { joints, look } = seen(model, straight(top));
    expect(look.sure).toBe(true);
    for (const bone of ["pelvis", "spine_02", "Head", ...SIDES.flatMap((s) => ["upperarm", "lowerarm", "hand", "thigh", "calf", "foot"].map((p) => `${p}_${s}`))])
      // Makers put the hips' own bone anywhere from below to above the line between the legs.
      expect(joints.at.get(bone)!.distanceTo(joint(bone)), bone).toBeLessThan(bone === "pelvis" ? 0.09 : 0.075);
    for (const s of SIDES) {
      expect(joints.fingers[s].map((f) => f.name).sort()).toEqual([...FINGERS].sort());
      for (const f of FINGERS) for (const n of [1, 2, 3]) expect(joints.at.get(`${f}_0${n}_${s}`)!.distanceTo(joint(`${f}_0${n}_${s}`)), `${f} ${n} ${s}`).toBeLessThan(0.035);
    }
  });

  it("stands up a model that lies down, looks aside or is in centimetres", async () => {
    for (const turn of [[0, 1], [0, 2], [1, 0], [1, 2]] as const) {
      const { model, top } = await posed("mannequin", 0);
      const file = new Group().add(model);
      model.rotation.set((turn[0] * Math.PI) / 2, (turn[1] * Math.PI) / 2, 0);
      file.scale.setScalar(100);
      const stand = await findStand(file);
      expect(stand.height).toBeCloseTo(top, 1);
      const { toe, at } = seen(file, stand).joints;
      expect(toe.l.z - at.get("foot_l")!.z, `turned ${turn}`).toBeGreaterThan(0.1);
      expect(at.get("Head")!.y, `turned ${turn}`).toBeGreaterThan(1.45);
      expect(at.get("hand_l")!.x, `turned ${turn}`).toBeGreaterThan(0.3);
    }
  }, 40_000);

  it("is not sure of a body in a thing that has none", () => {
    expect(lookAt(solidFrom(new BoxGeometry(0.6, 1, 0.4))).sure).toBe(false);
    // A sword fits a body whose limbs all lie together.
    const blade = [new BoxGeometry(0.06, 0.12, 0.03).translate(0, 0.06, 0), new BoxGeometry(0.24, 0.03, 0.04).translate(0, 0.135, 0), new BoxGeometry(0.05, 0.82, 0.01).translate(0, 0.56, 0)];
    expect(lookAt(solidFrom(...blade)).sure).toBe(false);
  });

  it("keeps to where a person put a joint, and to places from version 0.1", async () => {
    const { model, top } = await posed("mannequin", 0);
    const { solid, skin, look } = seen(model, straight(top));
    const marks: Marks = { ...look.marks, elbow_l: [0.5, 1.3, 0.02] };
    const { at } = jointsFrom(solid, skin, marks, { index_02_r: [-0.8, 1.4, 0.1], neck_01: [0, 1.5, 0] });
    expect(at.get("lowerarm_l")!.toArray()).toEqual([0.5, 1.3, 0.02]);
    expect(at.get("index_02_r")!.toArray()).toEqual([-0.8, 1.4, 0.1]);
    expect(at.get("neck_01")!.toArray()).toEqual([0, 1.5, 0]);
    const old = withOldMarks({ neck: [0, 1.52], elbow_l: [0.48, 1.42] }, look.marks, solid);
    expect(old.head.slice(0, 2)).toEqual([0, 1.52]);
    expect(old.elbow_l.slice(0, 2)).toEqual([0.48, 1.42]);
    expect(Math.abs(old.elbow_l[2] - look.marks.elbow_l[2])).toBeLessThan(0.05);
    expect(old.knee_r).toEqual(look.marks.knee_r);
  });
});

describe("binding the skin", () => {
  it.each(["mannequin", "mannequin-f"])("moves the skin of %s as its own maker's binding does", async (name) => {
    const { model, source, top, shift, joint } = await posed(name, 0);
    const { skins, skin, solid, joints: guess } = seen(model, straight(top));
    const joints: Joints = { ...guess, at: new Map([...guess.at.keys()].map((n) => [n, joint(n)])) };
    const made = await giveSkeleton(skins, skin, solid, joints, library.rig);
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
      expect(off.reduce((a, b) => a + b, 0) / off.length, clip).toBeLessThan(0.014);
      expect(off[Math.floor(off.length * 0.95)]!, clip).toBeLessThan(0.05);
    }
  }, 40_000);

  it("turns a statue into a character with fingers that is saved, opened and animated like any other", async () => {
    const { model, top } = await posed("mannequin-f", 45);
    const statue = new Group();
    for (const s of skinsOf(model, straight(top))) statue.add(new Mesh(s.geometry, s.material));
    const { skins, skin, solid, joints } = seen(statue, straight(1.2));
    const made = await giveSkeleton(skins, skin, solid, joints, library.rig);
    const bytes = await exportGlb(made, readRig(made), [], { mesh: true });
    const back = await readModelFile(new Blob([bytes as BlobPart]), "statue.glb");
    expect([back.hasMesh, back.notes]).toEqual([true, []]);
    const { rig } = back.source;
    const body = new Humanoid(rig);
    for (const f of FINGERS) expect(body.find(`${f}3_r`), f).toBeGreaterThan(0);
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
  }, 40_000);

  it("keeps a sword and a hat apart from the body, and fixes them to the hand and the head", async () => {
    const { model, top, joint } = await posed("mannequin", 0);
    const statue = new Group();
    for (const s of skinsOf(model, straight(top))) statue.add(new Mesh(s.geometry, s.material));
    expect(carriedBy(statue.clone())).toBeNull();
    expect((await bodyIn(statue.clone(), straight(top))).stand).toEqual(straight(top));
    const add = (name: string, shape: BufferGeometry, x: number, y: number, z: number) => { const m = new Mesh(shape, new MeshStandardMaterial()); m.name = name; m.position.set(x, y, z); statue.add(m); };
    const hand = joint("hand_l");
    add("Sword", new BoxGeometry(0.04, 0.05, 1), hand.x + 0.09, hand.y, hand.z + 0.4);
    add("Guard", new BoxGeometry(0.16, 0.05, 0.04), hand.x + 0.09, hand.y, hand.z + 0.1);
    add("Pouch", new BoxGeometry(0.1, 0.12, 0.05), 0.17, 0.95, 0);
    add("Hat", new ConeGeometry(0.3, 0.6, 24), 0, top + 0.17, 0);
    const found = await findStand(statue);
    expect([found.carries, found.tip, found.round]).toEqual([true, 0, 0]);
    const { cost: _, ...stand } = found;
    const { look } = await bodyIn(statue, stand);
    for (const [mark, bone] of [["wrist_l", "hand_l"], ["wrist_r", "hand_r"], ["knee_l", "calf_l"]] as const) expect(new Vector3(...look.marks[mark]).multiplyScalar((top + 0.47) / stand.height).distanceTo(joint(bone)), mark).toBeLessThan(0.09);

    const bare = hatOff(statue, { ...straight(top + 0.47), carries: true })!;
    expect(bare.height).toBeCloseTo(top, 2);
    const skins = skinsOf(statue, bare);
    expect(skins.filter((s) => s.held).map((s) => s.name).sort()).toEqual(["Guard", "Hat", "Sword"]);
    expect(hatOn(statue, bare).height).toBeCloseTo(top + 0.47, 2);
    const [skin, solid] = [surfaceOf(skins), solidOf(skins, bare.height)];
    const made = await giveSkeleton(skins, skin, solid, jointsFrom(solid, skin, lookAt(solid).marks), library.rig);
    const holds = (name: string) => {
      const mesh = made.children.find((c) => c.name === name) as SkinnedMesh;
      const [index, weight] = [mesh.geometry.getAttribute("skinIndex"), mesh.geometry.getAttribute("skinWeight")];
      return [...new Set(Array.from({ length: index.count }, (_, i) => `${mesh.skeleton.bones[index.getX(i)]!.name} ${weight.getX(i)}`))];
    };
    expect([holds("Sword"), holds("Guard"), holds("Hat")]).toEqual([["hand_l 1"], ["hand_l 1"], ["Head 1"]]);
  }, 40_000);

  it("shows the new skin in hard poses, the same on both sides", () => {
    const { rig } = library;
    const body = new Humanoid(rig);
    const test = stretches(rig);
    const pose = new Pose(rig);
    const at = (part: string) => pose.getWorldPos(body.need(part));
    const shown = new Set<string>();
    const open = at("middle3_l").distanceTo(at("hand_l"));
    for (let f = 0; f < test.frames; f++) {
      const now = stretchAt(f);
      shown.add(now);
      // A pose is held at the end of its turn, just before the next begins.
      if (stretchAt(f + 1) === now) continue;
      sampleMotion({ ...test, loop: false }, f, pose);
      const [l, r] = [at("hand_l"), at("hand_r")];
      if (now !== "Twist") expect(Math.hypot(l.x + r.x, l.y - r.y, l.z - r.z), now).toBeLessThan(0.05);
      if (now === "Arms up") expect(l.y).toBeGreaterThan(at("head").y + 0.2);
      if (now === "Sitting") expect(at("calf_l").z).toBeGreaterThan(at("pelvis").z + 0.3);
      if (now === "Fists") for (const s of SIDES) expect(at(`middle3_${s}`).distanceTo(at(`hand_${s}`))).toBeLessThan(open * 0.75);
    }
    expect([...shown]).toEqual(["Arms up", "Arms ahead", "Elbows", "Fists", "Sitting", "Legs apart", "Twist", "Standing"]);
  });
});
