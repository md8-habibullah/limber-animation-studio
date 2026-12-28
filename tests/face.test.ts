import { Bone, Group, Mesh, type Object3D, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { exportFbx, exportGlb } from "../src/core/export";
import { FACE, type FaceShape, faceOf, shapeAt } from "../src/core/face";
import { Humanoid } from "../src/core/humanoid";
import type { Layer } from "../src/core/layers";
import { type Motion, motionFromClip } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { readRig, type RigSource } from "../src/core/rig";
import { matchShapes } from "../src/core/shapes";
import { EXPRESSIONS, blinking, expressionOf, following, fromEyes, lookWay, speaking } from "../src/labs/faces";
import { giveFace } from "../src/labs/mask";
import "./files";
import { loadCharacter, loadLibrary } from "./load";

const bufferOf = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const named = (names: string[]) => Object.fromEntries([...matchShapes(names)].map(([at, of]) => [names[at]!, of.map((s) => FACE[s]!).join("+")]));

let model: Object3D;
let source: RigSource;
let talk: Motion;
beforeAll(async () => {
  model = await loadCharacter();
  giveFace(model);
  source = readRig(model);
  const idle = loadLibrary().read("Idle_Loop");
  const face = new Float32Array(idle.frames * FACE.length);
  for (let f = 0; f < idle.frames; f++) face.set(faceOf({ jawOpen: (f % 10) / 10, mouthSmileLeft: f / idle.frames, eyeLookUpRight: 0.4 }), f * FACE.length);
  talk = { ...idle, face };
});
const at = (m: Motion, name: FaceShape, f: number) => m.face![f * FACE.length + shapeAt(name)]!;
const keyed = (l: Layer, name: FaceShape) => l.face.get(shapeAt(name)) ?? [];

describe("finding face shapes", () => {
  it("knows the 52 by the ways they are written", () => {
    expect(named(["browDown_L", "eyeBlinkRight", "blendShape1.jawOpen", "CTRL_expressions_mouthSmile_R", "Mouth_Pucker", "Hair_long"])).toEqual({
      browDown_L: "browDownLeft", eyeBlinkRight: "eyeBlinkRight", "blendShape1.jawOpen": "jawOpen", CTRL_expressions_mouthSmile_R: "mouthSmileRight", Mouth_Pucker: "mouthPucker",
    });
    expect(matchShapes([...FACE].map((n) => n.replace(/(Left|Right)$/, (s) => `_${s[0]}`))).size).toBe(52);
  });
  it("finds the nearest shapes of characters with names of their own", () => {
    const vroid = named(["Fcl_ALL_Angry", "Fcl_BRW_Angry", "Fcl_BRW_Surprised", "Fcl_EYE_Close", "Fcl_EYE_Close_L", "Fcl_EYE_Close_R", "Fcl_MTH_Fun", "Fcl_MTH_Sorrow", "Fcl_MTH_A", "Fcl_MTH_I", "Fcl_MTH_U", "Fcl_MTH_O", "Fcl_HA_Hide"]);
    expect(vroid).toMatchObject({ Fcl_EYE_Close_L: "eyeBlinkLeft", Fcl_EYE_Close_R: "eyeBlinkRight", Fcl_MTH_A: "jawOpen", Fcl_MTH_Fun: "mouthSmileLeft+mouthSmileRight", Fcl_MTH_U: "mouthPucker", Fcl_MTH_O: "mouthFunnel", Fcl_BRW_Angry: "browDownLeft+browDownRight" });
    expect(vroid.Fcl_EYE_Close, "both eyes are taken already").toBeUndefined();
    expect(vroid.Fcl_HA_Hide).toBeUndefined();
    expect(named(["mouthOpen", "mouthSmile"])).toEqual({ mouthOpen: "jawOpen", mouthSmile: "mouthSmileLeft+mouthSmileRight" });
  });
  it("turns jaw and eyes when there are only joints for them, whichever way they lie", () => {
    const root = new Group();
    const head = Object.assign(new Bone(), { name: "Head" });
    head.position.y = 1.6;
    head.rotation.set(0.3, 1.1, -0.4);
    const jaw = Object.assign(new Bone(), { name: "Jaw" });
    const eye = Object.assign(new Bone(), { name: "LeftEye" });
    head.add(jaw, eye);
    root.add(head);
    const own = readRig(root);
    expect(own.face?.shaped).toBe(false);
    const looking = (bone: Bone, face: Float32Array) => { const pose = new Pose(own.rig); const before = bone.getWorldQuaternion(bone.quaternion.clone()).invert(); pose.face.set(face); pose.applyTo(own); root.updateMatrixWorld(true); return new Vector3(0, 0, 1).applyQuaternion(before).applyQuaternion(bone.getWorldQuaternion(bone.quaternion.clone())); };
    root.updateMatrixWorld(true);
    const down = looking(jaw, faceOf({ jawOpen: 1 }));
    expect(down.y).toBeLessThan(-0.3);
    expect(Math.abs(down.x)).toBeLessThan(1e-3);
    new Pose(own.rig).applyTo(own);
    root.updateMatrixWorld(true);
    expect(looking(eye, faceOf({ eyeLookOutLeft: 1 })).x, "the left eye looks out to the character's left").toBeGreaterThan(0.4);
  });
});

describe("the mannequin's face", () => {
  it("shows every one of the 52 shapes, on the front of the head", () => {
    expect(source.face!.shaped).toBe(true);
    expect(FACE.filter((_, i) => !source.face!.has.has(i))).toEqual([]);
    model.updateMatrixWorld(true);
    let points = 0;
    model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.name.startsWith("Face_")) return;
      const p = mesh.geometry.getAttribute("position");
      for (let i = 0; i < p.count; i++) { const v = new Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld); points++; if (!(v.y > 1.56 && v.y < 1.79 && v.z > 0.06 && v.z < 0.14 && Math.abs(v.x) < 0.075)) throw new Error(`${mesh.name} reaches ${v.toArray().map((n) => n.toFixed(3)).join(", ")}`); }
    });
    expect(points).toBeGreaterThan(1500);
  });
  it.each(["glb", "fbx"] as const)("keeps its face animation through a %s file", async (kind) => {
    const back = kind === "glb"
      ? await new GLTFLoader().parseAsync(bufferOf(await exportGlb(model, source, [talk], { mesh: true })), "").then((f) => ({ scene: f.scene as Object3D, clip: f.animations[0]! }))
      : (() => { const parse = async () => { const g = new FBXLoader().parse(bufferOf(await exportFbx(model, source, [talk], { mesh: true })), ""); return { scene: g as Object3D, clip: g.animations[0]! }; }; return parse(); })();
    const { scene, clip } = await back;
    const own = readRig(scene);
    expect(own.face!.has.size).toBe(52);
    const again = motionFromClip(clip, own);
    expect(again.face).toBeDefined();
    for (const f of [0, 7, 33]) for (const n of ["jawOpen", "mouthSmileLeft", "eyeLookUpRight", "browDownLeft"] as const) expect(at(again, n, f), `${n} on ${f}`).toBeCloseTo(at(talk, n, f), 2);
  });
  it("leaves the face out of a file without a body", async () => {
    const file = await new GLTFLoader().parseAsync(bufferOf(await exportGlb(model, source, [talk], { mesh: false })), "");
    expect(file.animations[0]!.tracks.some((t) => t.name.includes("morph"))).toBe(false);
  });
});

describe("faces that move by themselves", () => {
  it("has expressions between 0 and 1 that differ from each other", () => {
    const seen = Object.keys(EXPRESSIONS).map((n) => expressionOf(n as keyof typeof EXPRESSIONS));
    for (const f of seen) expect(f.every((v) => v >= 0 && v <= 1)).toBe(true);
    seen.forEach((a, i) => seen.forEach((b, k) => { if (i < k) expect(Math.hypot(...a.map((v, n) => v - b[n]!))).toBeGreaterThan(0.4); }));
  });
  it("blinks with both eyes, open at both ends of a loop", () => {
    const l = blinking(901, 30, 3.5);
    const left = keyed(l, "eyeBlinkLeft");
    const shut = left.filter((k) => k.value[0] === 1).map((k) => k.frame);
    expect(shut.length).toBeGreaterThanOrEqual(6);
    expect(shut.length).toBeLessThanOrEqual(14);
    expect(keyed(l, "eyeBlinkRight")).toEqual(left);
    expect([left[0]!.value[0], left.at(-1)!.value[0]]).toEqual([0, 0]);
    expect(left.every((k, i) => !i || k.frame > left[i - 1]!.frame)).toBe(true);
    expect(keyed(blinking(41, 30), "eyeBlinkLeft").length, "a short loop blinks once").toBe(3);
  });
  it("looks to the left, up and down", () => {
    expect(lookWay(new Vector3(0.5, 0, 1))).toMatchObject({ eyeLookInLeft: 0, eyeLookOutRight: 0 });
    expect(lookWay(new Vector3(0.5, 0, 1)).eyeLookOutLeft!).toBeGreaterThan(0.8);
    expect(lookWay(new Vector3(0, 0.3, 1)).eyeLookUpLeft!).toBeGreaterThan(0.5);
    const body = new Humanoid(source.rig);
    const rest = new Pose(source.rig);
    const ahead = fromEyes(body, rest, rest, new Vector3(0, rest.getWorldPos(body.need("head")).y * 1.08, 5));
    expect(Math.abs(ahead.x) + Math.abs(ahead.y)).toBeLessThan(0.05);
    const l = following(body, () => rest, rest, 31, (f) => new Vector3(f - 15, 1.69, 5));
    const out = keyed(l, "eyeLookOutLeft");
    expect(out[0]!.value[0]).toBe(0);
    expect(out.at(-1)!.value[0]).toBe(1);
    expect(out.at(-1)!.frame).toBe(30);
  });
  it("opens the mouth for a loud voice, rounds it for low tones and closes it in silence", () => {
    const rate = 16_000;
    const sound = new Float32Array(rate * 3);
    const tones = (from: number, to: number, all: [number, number][]) => { for (let i = from * rate; i < to * rate; i++) sound[i] = all.reduce((s, [hz, a]) => s + a * Math.sin((2 * Math.PI * hz * i) / rate), 0); };
    tones(0, 1, [[150, 0.1], [750, 0.3], [1150, 0.2], [2500, 0.04]]);
    tones(2, 3, [[150, 0.1], [320, 0.4], [700, 0.05]]);
    const l = speaking(sound, rate, 0, 91, 30);
    const value = (n: FaceShape, f: number) => { const k = keyed(l, n); const b = k.findIndex((x) => x.frame >= f); const [p, q] = [k[Math.max(0, b - 1)]!, k[b]!]; return q.frame === p.frame ? q.value[0]! : p.value[0]! + ((q.value[0]! - p.value[0]!) * (f - p.frame)) / (q.frame - p.frame); };
    expect(value("jawOpen", 15)).toBeGreaterThan(0.4);
    expect(value("jawOpen", 45)).toBeLessThan(0.05);
    expect(value("mouthFunnel", 75)).toBeGreaterThan(value("mouthFunnel", 15) + 0.15);
    expect(() => speaking(new Float32Array(rate), rate, 0, 30, 30)).toThrow(/silent/);
  });
});
