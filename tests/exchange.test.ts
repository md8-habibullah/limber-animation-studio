import { Bone, Group, type Object3D, Quaternion, type SkinnedMesh, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { exportFbx, exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { inFileOnly } from "../src/core/import";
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

  it("leaves the mesh out when asked, and the shown pose as it was", async () => {
    const shown = sampleMotion(idle, 40, new Pose(source.rig));
    shown.applyTo(source);
    const before = source.objects.map((o) => o.quaternion.clone());
    const file = await new GLTFLoader().parseAsync(bufferOf(await exportGlb(model, source, [idle], { mesh: false })), "");
    expect(meshesIn(file.scene)).toHaveLength(0);
    source.objects.forEach((o, i) => expect(o.quaternion.equals(before[i]!)).toBe(true));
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

  it("never asks another computer for what a model names", () => {
    for (const url of ["https://example.com/skin.png", "//example.com/skin.png", "textures/skin.png"]) expect(inFileOnly.resolveURL(url)).toMatch(/^data:image\/png/);
    for (const url of ["blob:http://127.0.0.1:5190/1", "data:image/png;base64,AA=="]) expect(inFileOnly.resolveURL(url)).toBe(url);
  });
});
