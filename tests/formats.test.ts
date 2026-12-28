import { beforeAll, describe, expect, it } from "vitest";
import { pieceOf } from "../src/core/bundle";
import { bvhOf } from "../src/core/bvh";
import { checkFile } from "../src/core/check";
import { exportFbx, exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { readModel } from "../src/core/import";
import { matchParts } from "../src/core/match";
import { cut, type Motion, restMotion, secondsOf } from "../src/core/motion";
import { mp4Of } from "../src/core/mp4";
import { NAME_STYLES, namesFor } from "../src/core/names";
import { Pose } from "../src/core/pose";
import { Rig, type RigSource, readRig } from "../src/core/rig";
import { tPose } from "../src/core/tpose";
import { vrmaOf } from "../src/core/vrma";
import { ANIMALS, buildAnimal } from "../src/labs/animals";
import { fileFrom, fileName, godotName, readmeOf, sheetOf, type Target, TARGET_IDS, TARGETS } from "../src/labs/targets";
import "./files";
import { loadCharacter, loadLibrary } from "./load";
import { bonesOf, SKELETONS } from "./skeletons";

let model: Awaited<ReturnType<typeof loadCharacter>>;
let source: RigSource;
let walk: Motion;
let roll: Motion;
beforeAll(async () => {
  model = await loadCharacter();
  source = readRig(model);
  const library = loadLibrary();
  walk = library.read("Walk_Loop");
  roll = library.read("Roll");
});
const blob = (data: Uint8Array) => new Blob([data as BlobPart]);

describe("names of the bones", () => {
  it("are found again as the same parts in every style", () => {
    const parts = new Humanoid(source.rig);
    for (const style of NAME_STYLES) {
      const names = namesFor(source.rig, style);
      expect(new Set(names.map((n) => n.toLowerCase())).size, style).toBe(names.length);
      const again = new Humanoid(new Rig(source.rig.bones.map((b, i) => ({ ...b, name: names[i]! }))));
      for (const part of Humanoid.order) expect(again.find(part), `${style} ${part}`).toBe(parts.find(part));
      expect(again.spine, style).toEqual(parts.spine);
    }
  });
  it("are those the programs use", () => {
    const { rig } = source;
    const called = (style: (typeof NAME_STYLES)[number], part: string) => namesFor(rig, style)[new Humanoid(rig).need(part)];
    expect(called("unreal", "head")).toBe("head");
    expect(called("unreal", "toe_l")).toBe("ball_l");
    expect(called("unreal", "index1_r")).toBe("index_01_r");
    expect(called("unity", "thigh_l")).toBe("LeftUpperLeg");
    expect(called("unity", "thumb2_l")).toBe("LeftThumbIntermediate");
    expect(called("godot", "thumb1_l")).toBe("LeftThumbMetacarpal");
    expect(called("godot", "pinky3_r")).toBe("RightLittleDistal");
    expect(called("mixamo", "calf_r")).toBe("mixamorig:RightLeg");
    expect(called("mixamo", "index1_l")).toBe("mixamorig:LeftHandIndex1");
    expect(called("vrm", "pelvis")).toBe("hips");
    expect(namesFor(rig, "unity").slice(0, 5)).toEqual(["Root", "Hips", "Spine", "Chest", "UpperChest"]);
  });
  it("leave an animal and helper bones alone, and never give two bones one name", () => {
    const deer = readRig(buildAnimal(ANIMALS.deer!)).rig;
    expect(namesFor(deer, "unity")).toEqual(deer.bones.map((b) => b.name));
    for (const [who, text] of Object.entries(SKELETONS)) {
      const plain = new Rig(bonesOf(text));
      const rig = new Rig(plain.bones, matchParts(plain).parts);
      for (const style of NAME_STYLES) expect(new Set(namesFor(rig, style)).size, `${who} ${style}`).toBe(rig.size);
    }
  });
  it("go into the file with everything else unchanged", async () => {
    for (const style of ["unreal", "unity", "godot", "mixamo"] as const) {
      const names = namesFor(source.rig, style);
      for (const [how, name] of [[exportFbx, "a.fbx"], [exportGlb, "a.glb"]] as const) {
        const file = blob(await how(model, source, [walk], { mesh: true, names }));
        expect(await checkFile(file, name, source.rig, [walk], { model, source }, names), `${style} ${name}`).toEqual([]);
        // The colon is not kept by three.js, but it has to be in the file.
        expect(new TextDecoder("latin1").decode(await file.arrayBuffer())).toContain(names[1]);
      }
    }
  });
});

describe("the T-pose", () => {
  it("stands straight with the arms out and the palms down", () => {
    const { rig } = source;
    const pose = tPose(rig);
    const body = new Humanoid(rig);
    const way = (a: string, b: string) => pose.getWorldPos(body.need(b)).sub(pose.getWorldPos(body.need(a))).normalize();
    for (const [s, x] of [["l", 1], ["r", -1]] as const) {
      expect(way(`upperarm_${s}`, `hand_${s}`).x * x).toBeGreaterThan(0.9999);
      expect(way(`index1_${s}`, `index3_${s}`).x * x).toBeGreaterThan(0.999);
      expect(way(`pinky1_${s}`, `index1_${s}`).z).toBeGreaterThan(0.9);
      expect(way(`thigh_${s}`, `foot_${s}`).y).toBeLessThan(-0.9999);
      expect(Math.abs(way(`foot_${s}`, `toe_${s}`).x)).toBeLessThan(0.001);
    }
    const rest = new Pose(rig);
    const foot = (p: Pose) => Math.min(p.getWorldPos(body.need("foot_l")).y, p.getWorldPos(body.need("foot_r")).y);
    expect(foot(pose)).toBeCloseTo(foot(rest), 4);
  });
});

describe("BVH and VRMA", () => {
  it("play the same when they are opened again", async () => {
    for (const m of [walk, roll]) {
      const bvh = bvhOf(source.rig, m);
      expect(await checkFile(blob(bvh.data), "a.bvh", source.rig, [m], undefined, bvh.names), `bvh ${m.name}`).toEqual([]);
      const vrma = vrmaOf(source.rig, [m]);
      expect(await checkFile(blob(vrma.data), "a.vrma", source.rig, [m], undefined, vrma.names), `vrma ${m.name}`).toEqual([]);
    }
  });
  it("keep the skeleton in a GLB without a body, as bones with a skin", async () => {
    const bare = await exportGlb(model, source, [walk], { mesh: false });
    expect(await checkFile(blob(bare), "a.glb", source.rig, [walk])).toEqual([]);
    const json = JSON.parse(new TextDecoder().decode(bare.subarray(20, 20 + new DataView(bare.buffer).getUint32(12, true)))) as { skins: { joints: number[]; inverseBindMatrices: number }[]; accessors: { count: number; bufferView: number }[]; bufferViews: { byteOffset: number }[]; nodes: { name: string }[] };
    expect(json.skins[0]!.joints).toHaveLength(source.rig.size);
    expect(json.skins[0]!.joints.map((j) => json.nodes[j]!.name)).toEqual(source.rig.bones.map((b) => b.name));
    expect(json.accessors[json.skins[0]!.inverseBindMatrices]!.count).toBe(source.rig.size);
    expect(json.bufferViews[json.accessors[json.skins[0]!.inverseBindMatrices]!.bufferView]!.byteOffset % 4).toBe(0);
  });
  it("start a BVH at the hips, and count it in centimetres", () => {
    const text = new TextDecoder().decode(bvhOf(source.rig, walk).data);
    expect(text).toMatch(/^HIERARCHY\nROOT pelvis\n{\n {2}OFFSET 0 0 0\n {2}CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation\n/);
    expect(text).toContain(`Frames: ${walk.frames}\nFrame Time: 0.0333333`);
    const first = text.split("\n").find((_, i, all) => all[i - 1]?.startsWith("Frame Time"))!.split(" ").map(Number);
    expect(first[1]).toBeGreaterThan(70);
    expect(first).toHaveLength(3 + 3 * (text.match(/ROOT|JOINT/g)!.length));
  });
  it("say which part of the body is which in a VRMA, and refuse an animal", async () => {
    const { data } = vrmaOf(source.rig, [walk]);
    const read = await readModel(pieceOf("a.vrma", blob(data)), []);
    expect(new Humanoid(read.source.rig).missing()).toEqual([]);
    expect(read.source.rig.parts).toMatchObject({ pelvis: "hips", spine3: "upperChest", thumb1_l: "leftThumbMetacarpal" });
    const text = new TextDecoder("latin1").decode(data);
    const json = JSON.parse(text.slice(20, 20 + new DataView(data.buffer).getUint32(12, true))) as { nodes: { name: string; rotation?: number[] }[]; animations: { channels: { target: { node: number; path: string } }[] }[] };
    expect(json.nodes.some((n) => n.rotation)).toBe(false);
    // Only the hips may travel.
    expect(json.animations[0]!.channels.filter((c) => c.target.path === "translation").map((c) => json.nodes[c.target.node]!.name)).toEqual(["hips"]);
    const deer = readRig(buildAnimal(ANIMALS.deer!)).rig;
    expect(() => vrmaOf(deer, [restMotion(deer, "Stand", 2)])).toThrow(/person/);
    expect(bvhOf(deer, restMotion(deer, "Stand", 2)).data.length).toBeGreaterThan(500);
  });
});

describe("MP4", () => {
  it("tells where each picture lies", () => {
    const frames = Array.from({ length: 70 }, (_, i) => ({ data: new Uint8Array(10 + i).fill(i), key: i % 48 === 0, at: (i * 1000) / 24 }));
    const file = mp4Of(frames, { width: 1280, height: 720, fps: 24, setup: new Uint8Array([1, 0x42, 0, 0x1f, 0xff, 0xe0, 0]) });
    const view = new DataView(file.buffer);
    const top: Record<string, { at: number; size: number }> = {};
    const boxes = (from: number, to: number, into: (kind: string, at: number, size: number) => void) => { for (let at = from; at < to;) { const size = view.getUint32(at); into(new TextDecoder().decode(file.subarray(at + 4, at + 8)), at, size); at += size; } };
    boxes(0, file.length, (kind, at, size) => { top[kind] = { at, size }; });
    expect(Object.keys(top)).toEqual(["ftyp", "moov", "mdat"]);
    expect(top.mdat!.at + top.mdat!.size).toBe(file.length);
    const find = (from: number, to: number, path: readonly string[]): number => { let found = -1; boxes(from, to, (kind, at, size) => { if (kind === path[0]) found = path.length > 1 ? find(at + 8, at + size, path.slice(1)) : at; }); return found; };
    const stbl = ["moov", "trak", "mdia", "minf", "stbl"];
    const stco = find(0, file.length, [...stbl, "stco"]);
    expect(view.getUint32(stco + 16)).toBe(top.mdat!.at + 8);
    const stsz = find(0, file.length, [...stbl, "stsz"]);
    expect([view.getUint32(stsz + 16), view.getUint32(stsz + 20), view.getUint32(stsz + 20 + 69 * 4 + 4 - 4)]).toEqual([70, 10, 79]);
    const stss = find(0, file.length, [...stbl, "stss"]);
    expect([view.getUint32(stss + 12), view.getUint32(stss + 16), view.getUint32(stss + 20)]).toEqual([2, 1, 49]);
  });
});

describe("where a file goes", () => {
  const words = { name: "Walk Loop", character: "Robot", n: "01", fps: 30, for: "unity" };
  it("names files by a pattern, for every system and script", () => {
    expect(fileFrom("{character}@{name}", words)).toBe("Robot@Walk_Loop");
    expect(fileFrom("{n}_{name}_{fps}", words)).toBe("01_Walk_Loop_30");
    expect(fileFrom("hero walk", words)).toBe("hero_walk");
    expect(fileFrom("{nam}/{name}", words)).toBe("nam_Walk_Loop");
    expect(fileName("  হাঁটা: ধীরে ")).toBe("হাঁটা_ধীরে");
    expect(fileName("../../etc/passwd")).toBe("etc_passwd");
    expect(fileName("???")).toBe("animation");
  });
  it("gives Godot names that say what a loop is, and only that", () => {
    const m = (name: string, loop: boolean) => godotName({ ...walk, name, loop });
    expect(m("Walk_Loop", true)).toBe("Walk-loop");
    expect(m("Walk Loop", true)).toBe("Walk-loop");
    expect(m("Sneak", true)).toBe("Sneak-loop");
    expect(m("Walk_Loop", false)).toBe("Walk");
    expect(m("Loop", false)).toBe("Animation");
  });
  it("tells the helpers what is in each file, and the person what to do", () => {
    const items = [{ file: "Robot.fbx", character: true, clips: [] }, { file: "Robot@Roll.fbx", character: false, clips: [roll] }];
    const sheet = JSON.parse(sheetOf("unity", "Robot", true, "Root", (m) => m === roll, items)) as { root: string; person: boolean; files: { file: string; clips: object[] }[] };
    expect(sheet).toMatchObject({ person: true, root: "Root", files: [{ file: "Robot.fbx", clips: [] }, { file: "Robot@Roll.fbx", clips: [{ name: "Roll", loop: false, on_the_spot: true, fps: 30 }] }] });
    for (const id of TARGET_IDS) {
      const { formats, helper, steps }: Target = TARGETS[id];
      expect(formats.length).toBeGreaterThan(0);
      if (id !== "video") expect(readmeOf(id, items)).toContain(`1. ${steps[0]}`);
      if (helper) { expect(helper.text).toContain("limber.json"); expect(steps.join(" ")).toContain(helper.path.split("/").pop()); }
    }
  });
  it("cuts a part out, which is no loop any more", () => {
    const part = cut(walk, 5, 14);
    expect([part.frames, part.loop, secondsOf(part)]).toEqual([10, false, 0.3]);
    expect([...part.rot.slice(0, 8)]).toEqual([...walk.rot.slice(5 * walk.bones * 4, 5 * walk.bones * 4 + 8)]);
    expect(cut(walk, 0, walk.frames - 1)).toBe(walk);
    expect(cut(walk, 14, 5).frames).toBe(10);
    expect(cut(walk, 999, 5000).frames).toBe(1);
  });
});
