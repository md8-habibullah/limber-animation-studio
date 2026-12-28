import { Bone, BoxGeometry, BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, type Object3D, Quaternion, type SkinnedMesh, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { pieceOf } from "../src/core/bundle";
import { checkFile } from "../src/core/check";
import { exportFbx, exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { readModel } from "../src/core/import";
import { type Motion, motionFromClip, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { type RigSource, readRig } from "../src/core/rig";
import { inPlace, retarget } from "../src/core/retarget";
import "./files";
import { loadCharacter, loadLibrary } from "./load";

let model: Object3D;
let source: RigSource;
let idle: Motion;
beforeAll(async () => {
  model = await loadCharacter();
  source = readRig(model);
  idle = loadLibrary().read("Idle_Loop");
});
const bufferOf = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

/** Largest gap between the original's bones and a re-read file's, matched by name. */
function gap(back: RigSource, motion: Motion, scale: number): number {
  let worst = 0;
  for (const f of [0, 33, 70]) {
    const a = sampleMotion(idle, f, new Pose(source.rig));
    const b = sampleMotion(motion, f, new Pose(back.rig));
    source.rig.bones.forEach((bone, i) => {
      const seen = b.getWorldPos(back.rig.need(bone.name)).multiplyScalar(scale);
      worst = Math.max(worst, seen.distanceTo(a.getWorldPos(i)));
    });
  }
  return worst;
}
const meshesIn = (o: Object3D) => {
  const out: SkinnedMesh[] = [];
  o.traverse((c) => (c as SkinnedMesh).isSkinnedMesh && out.push(c as SkinnedMesh));
  return out;
};

describe("files", () => {
  it("writes a GLB that plays the same when read back", async () => {
    const file = await new GLTFLoader().parseAsync(bufferOf(await exportGlb(model, source, [idle], { mesh: true })), "");
    const back = readRig(file.scene);
    expect(meshesIn(file.scene).length).toBeGreaterThan(0);
    expect(gap(back, motionFromClip(file.animations[0]!, back), 1)).toBeLessThan(0.001);
  });

  it("writes an FBX in centimetres that plays the same when read back", async () => {
    const group = new FBXLoader().parse(bufferOf(await exportFbx(model, source, [idle], { mesh: true })), "");
    const back = readRig(group);
    const hip = new Pose(back.rig).getWorldPos(back.rig.need("pelvis"));
    expect(hip.y).toBeGreaterThan(85);
    expect(hip.y).toBeLessThan(98);
    expect(meshesIn(group).length).toBeGreaterThan(0);
    expect(gap(back, motionFromClip(group.animations[0]!, back), 0.01)).toBeLessThan(0.002);
  });

  it("says in an FBX that the body faces the front, as other programs do", async () => {
    // three.js does not look at this, so a mistake here only shows in Blender, Unity and Unreal.
    const bytes = await exportFbx(model, source, [idle], { mesh: false });
    const text = new TextDecoder("latin1").decode(bytes);
    // A name, then "int", "Integer" and an empty text, each with its length before it, and then the number.
    const said = (name: string) => new DataView(bytes.buffer, bytes.byteOffset).getInt32(text.indexOf(`S${String.fromCharCode(name.length)}\0\0\0${name}S`) + 5 + name.length + 26, true);
    expect(["UpAxis", "UpAxisSign", "FrontAxis", "FrontAxisSign", "CoordAxis", "CoordAxisSign"].map(said)).toEqual([1, 1, 2, 1, 0, 1]);
  });

  it("leaves the mesh out when asked, and the shown pose as it was", async () => {
    const shown = sampleMotion(idle, 40, new Pose(source.rig));
    shown.applyTo(source);
    const before = source.objects.map((o) => o.quaternion.clone());
    const file = await new GLTFLoader().parseAsync(bufferOf(await exportGlb(model, source, [idle], { mesh: false })), "");
    expect(meshesIn(file.scene)).toHaveLength(0);
    source.objects.forEach((o, i) => expect(o.quaternion.equals(before[i]!)).toBe(true));
  });
});

/** The same character with its skeleton counted in centimetres under a node that makes it small again, as Mixamo files are. */
async function scaledBody(): Promise<Object3D> {
  const body = await loadCharacter();
  const top = readRig(body).objects[0]!;
  const armature = new Group();
  armature.name = "Armature";
  armature.scale.setScalar(0.01);
  top.parent!.add(armature);
  armature.add(top);
  top.traverse((o) => { o.position.multiplyScalar(100); });
  const larger = new Matrix4().makeScale(100, 100, 100);
  const done = new Set<Matrix4>();
  for (const m of meshesIn(body)) { armature.add(m); for (const i of m.skeleton.boneInverses) if (!done.has(i)) { done.add(i); i.premultiply(larger); } }
  body.updateMatrixWorld(true);
  return body;
}

describe("the body in a file", () => {
  const written = async (body: Object3D, change?: (bytes: Uint8Array) => Uint8Array) => {
    const own = readRig(body);
    const all: string[][] = [];
    for (const [how, name] of [[exportFbx, "a.fbx"], [exportGlb, "a.glb"]] as const) {
      const bytes = await how(body, own, [idle], { mesh: true });
      all.push(await checkFile(new Blob([(change?.(bytes) ?? bytes) as BlobPart]), name, own.rig, [idle], { model: body, source: own }));
    }
    return all;
  };
  it("is where it was, also when the skeleton is scaled", async () => {
    expect(await written(model)).toEqual([[], []]);
    const scaled = await scaledBody();
    expect(await written(scaled)).toEqual([[], []]);
    const group = new FBXLoader().parse(bufferOf(await exportFbx(scaled, readRig(scaled), [idle], { mesh: true })), "");
    group.updateMatrixWorld(true);
    group.traverse((o) => expect(o.getWorldScale(new Vector3()).x, o.name).toBeCloseTo(1, 4));
  });
  it("stays right when a file is brought in and written again, twice", async () => {
    const things = await loadCharacter();
    const sword = new Mesh(new BoxGeometry(2, 90, 5), new MeshStandardMaterial());
    sword.name = "Sword";
    sword.scale.setScalar(0.01);
    things.getObjectByName("hand_r")!.add(sword);
    things.updateMatrixWorld(true);
    for (const first of [things, await scaledBody()]) {
      let body: Object3D = first;
      for (let n = 0; n < 2; n++) {
        const own = readRig(body);
        const bytes = await exportFbx(body, own, [idle], { mesh: true });
        const group = new FBXLoader().parse(bufferOf(bytes), "");
        // The points themselves are in centimetres, for readers that look at nothing else.
        for (const m of meshesIn(group)) { m.geometry.computeBoundingBox(); const { y } = m.geometry.boundingBox!.getSize(new Vector3()); expect(y, `${m.name} on turn ${n}`).toBeLessThan(250); }
        expect(Math.max(...meshesIn(group).map((m) => m.geometry.boundingBox!.max.y))).toBeGreaterThan(100);
        group.traverse((o) => expect(o.scale.x, o.name).toBeCloseTo(1, 4));
        const blade = group.getObjectByName("Sword") as Mesh | undefined;
        blade?.geometry.computeBoundingBox();
        expect(blade?.geometry.boundingBox!.getSize(new Vector3()).y ?? 90).toBeCloseTo(90, 1);
        const read = await readModel(pieceOf("a.fbx", new Blob([bytes as BlobPart])), []);
        expect(await checkFile(new Blob([bytes as BlobPart]), "a.fbx", own.rig, [idle], { model: body, source: own }), `turn ${n}`).toEqual([]);
        body = read.model;
      }
      expect(await written(body)).toEqual([[], []]);
    }
  });
  it("is missed when it is not there or has another size", async () => {
    const own = readRig(model);
    const bare = await exportGlb(model, own, [idle], { mesh: false });
    expect(await checkFile(new Blob([bare as BlobPart]), "a.glb", own.rig, [idle], { model, source: own })).toEqual(["The body is not in the file."]);
    const small = await loadCharacter();
    for (const m of meshesIn(small)) m.geometry = m.geometry.clone().scale(0.5, 0.5, 0.5);
    const bytes = await exportGlb(small, readRig(small), [idle], { mesh: true });
    expect((await checkFile(new Blob([bytes as BlobPart]), "a.glb", own.rig, [idle], { model, source: own })).join()).toMatch(/The body is/);
  });
  it("keeps points that were stored as small whole numbers, and the shapes of a face", async () => {
    const packed = await loadCharacter();
    const [mesh] = meshesIn(packed);
    const from = mesh!.geometry.getAttribute("position");
    const small = new BufferAttribute(Int16Array.from({ length: from.count * 3 }, (_, i) => Math.round((from.getComponent(Math.floor(i / 3), i % 3) / 2) * 32767)), 3, true);
    mesh!.geometry = mesh!.geometry.clone().setAttribute("position", small);
    for (const m of meshesIn(packed)) if (m !== mesh) m.removeFromParent();
    mesh!.bindMatrix.makeScale(2, 2, 2);
    mesh!.bindMatrixInverse.copy(mesh!.bindMatrix).invert();
    const up = new Float32Array(from.count * 3);
    for (let i = 0; i < from.count; i++) up[i * 3 + 1] = 0.05;
    mesh!.geometry.morphAttributes.position = [new BufferAttribute(up, 3)];
    mesh!.geometry.morphTargetsRelative = true;
    mesh!.updateMorphTargets();
    const own = readRig(packed);
    const bytes = await exportFbx(packed, own, [idle], { mesh: true });
    expect(await checkFile(new Blob([bytes as BlobPart]), "a.fbx", own.rig, [idle], { model: packed, source: own })).toEqual([]);
    const back = meshesIn(new FBXLoader().parse(bufferOf(bytes), ""))[0]!;
    // Five centimetres here are ten in the world, since this body is made twice as large.
    const { geometry: g } = back;
    const shift = g.morphAttributes.position![0]!.getY(0) - (g.morphTargetsRelative ? 0 : g.getAttribute("position").getY(0));
    expect(shift).toBeCloseTo(10, 1);
  });
});

/** A Mixamo-style body: other names, centimetres, arms hanging at 45 degrees, facing -Z, taller. */
function otherBody(): RigSource {
  const out = new Group();
  const holder = new Group();
  holder.scale.setScalar(0.01);
  holder.rotation.y = Math.PI;
  out.add(holder);
  const bone = (name: string, parent: Object3D, x: number, y: number, z: number) => {
    const b = new Bone();
    b.name = `mixamorig${name}`;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = bone("Hips", holder, 0, 110, 0);
  const chest = bone("Spine2", bone("Spine1", bone("Spine", hips, 0, 12, 0), 0, 14, 0), 0, 14, 0);
  bone("Head", bone("Neck", chest, 0, 18, 0), 0, 9, 0);
  for (const [side, s] of [["Left", 1], ["Right", -1]] as const) {
    const arm = bone(`${side}Arm`, bone(`${side}Shoulder`, chest, 4 * s, 12, 0), 14 * s, 0, 0);
    bone(`${side}Hand`, bone(`${side}ForeArm`, arm, 20 * s, -20, 0), 19 * s, -19, 0);
    const leg = bone(`${side}UpLeg`, hips, 10 * s, -4, 0);
    bone(`${side}ToeBase`, bone(`${side}Foot`, bone(`${side}Leg`, leg, 0, -48, 0), 0, -48, 0), 0, -8, 14);
  }
  return readRig(out);
}

describe("moving motion between bodies", () => {
  it("finds every part it needs under Unreal and Mixamo names", () => {
    expect(new Humanoid(source.rig).missing()).toEqual([]);
    expect(new Humanoid(source.rig).spine).toHaveLength(3);
    expect(new Humanoid(otherBody().rig).missing()).toEqual([]);
  });

  it("gives back the same motion on the same body", () => {
    const same = retarget(idle, source.rig, source.rig);
    for (const f of [0, 40]) {
      const a = sampleMotion(idle, f, new Pose(source.rig));
      const b = sampleMotion(same, f, new Pose(source.rig));
      for (const part of ["head", "hand_l", "hand_r", "foot_l", "foot_r"]) {
        const i = new Humanoid(source.rig).need(part);
        expect(b.getWorldPos(i).distanceTo(a.getWorldPos(i))).toBeLessThan(0.002);
      }
    }
  });

  it("points a different body's limbs the same way, turned to its own front", () => {
    const other = otherBody();
    const moved = retarget(idle, source.rig, other.rig);
    const a = sampleMotion(idle, 25, new Pose(source.rig));
    const b = sampleMotion(moved, 25, new Pose(other.rig));
    const ha = new Humanoid(source.rig);
    const hb = new Humanoid(other.rig);
    const half = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    for (const [p, q] of [["upperarm_l", "lowerarm_l"], ["lowerarm_r", "hand_r"], ["thigh_l", "calf_l"], ["calf_r", "foot_r"]] as const) {
      const da = a.getWorldPos(ha.need(q)).sub(a.getWorldPos(ha.need(p))).normalize().applyQuaternion(half);
      const db = b.getWorldPos(hb.need(q)).sub(b.getWorldPos(hb.need(p))).normalize();
      expect(da.dot(db)).toBeGreaterThan(0.999);
    }
    expect(b.getWorldPos(hb.need("pelvis")).y).toBeGreaterThan(1);
  });

  it("takes travel out and keeps the pose", () => {
    const walk: Motion = { ...idle, loop: false, pos: idle.pos.slice() };
    const root = source.rig.need("root");
    for (let f = 0; f < walk.frames; f++) walk.pos[(f * walk.bones + root) * 3 + 2] = f * 0.03;
    const spot = inPlace(source.rig, walk);
    const hip = new Humanoid(source.rig).need("pelvis");
    const z = (m: Motion, f: number) => sampleMotion({ ...m, loop: false }, f, new Pose(source.rig)).getWorldPos(hip).z;
    expect(z(walk, 75) - z(walk, 0)).toBeGreaterThan(2);
    expect(Math.abs(z(spot, 75) - z(spot, 0))).toBeLessThan(1e-4);
  });
});
