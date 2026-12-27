import "./files";
import { readFileSync } from "node:fs";
import { Box3, type Object3D, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { pieceOf } from "../src/core/bundle";
import { exportFbx, exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { likelyScale, NeedsSkeleton, openModel, type ReadModel, readModel, readModelFile } from "../src/core/import";
import { partsByName, skeletonKey } from "../src/core/match";
import { type Motion, sampleMotion } from "../src/core/motion";
import { Pictures, WHITE } from "../src/core/pictures";
import { Pose } from "../src/core/pose";
import { type RigSource, readRig } from "../src/core/rig";
import { joinGlb, splitGlb, withoutAnimations, withoutImages, withoutMeshes } from "../tools/glb";
import { loadCharacter, loadLibrary } from "./load";

interface Node { name?: string; mesh?: number; skin?: number; children?: number[]; scale?: number[]; rotation?: number[]; translation?: number[] }
interface Json { nodes: Node[]; scenes: { nodes: number[] }[]; scene?: number; skins?: { joints: number[] }[]; [k: string]: unknown }

let source: RigSource;
let walk: Motion;
/** The mannequin as a file with one animation in it. */
let glb: Uint8Array;
let tall = 0;
beforeAll(async () => {
  const model = await loadCharacter();
  source = readRig(model);
  walk = loadLibrary().read("Walk_Loop");
  tall = heightOf(model);
  glb = await exportGlb(model, source, [walk], { mesh: true });
});
const heightOf = (o: Object3D) => new Box3().setFromObject(o, true).getSize(new Vector3()).y;
const changed = (change: (json: Json) => void, from = glb) => { const { json, bin } = splitGlb(from); change(json as unknown as Json); return joinGlb(json, bin); };
/** Puts everything in a file under one node that is moved, turned or scaled. */
const under = (node: Node) => (json: Json) => { const scene = json.scenes[json.scene ?? 0]!; json.nodes.push({ name: "Outer", ...node, children: scene.nodes }); scene.nodes = [json.nodes.length - 1]; };
const read = (bytes: Uint8Array, name = "hero.glb") => readModelFile(new Blob([bytes as BlobPart]), name);
const said = (r: ReadModel) => r.notes.map((n) => n.text).join(" ");

/** The largest gap between where a read body's joints are and where they should be, in metres. */
function off(got: ReadModel, motion?: Motion, frame = 12): number {
  const [want, have] = [new Pose(source.rig), new Pose(got.source.rig)];
  if (motion) { sampleMotion(walk, frame, want); sampleMotion(motion, frame, have); }
  const [a, b] = [new Humanoid(source.rig), new Humanoid(got.source.rig)];
  return Math.max(...["pelvis", "head", "hand_l", "hand_r", "foot_l", "foot_r"].map((p) => want.getWorldPos(a.need(p)).distanceTo(have.getWorldPos(b.need(p)))));
}

describe("reading a character", () => {
  it("takes a good file as it is", async () => {
    const got = await read(glb);
    expect([got.how, got.hasMesh, got.notes]).toEqual(["names", true, []]);
    expect(off(got)).toBeLessThan(0.002);
    const [motion] = got.motions();
    expect([motion!.name, motion!.fps]).toEqual(["hero", 30]);
    expect(off(got, motion)).toBeLessThan(0.004);
  });

  it.each([
    ["in centimetres", { scale: [100, 100, 100] }, "made in centimetres"],
    ["lying down", { rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2] }, "stood up"],
    ["facing back", { rotation: [0, 1, 0, 0] }, "turned round"],
    ["facing aside", { rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }, "turned to the front"],
    ["far off to one side", { translation: [30, 0, 4] }, "moved to the middle"],
  ] as const)("puts a body right that is %s, and its animation with it", async (_, node, note) => {
    const got = await read(changed(under(node as unknown as Node)));
    expect(said(got)).toContain(note);
    expect(heightOf(got.model)).toBeCloseTo(tall, 1);
    expect(off(got)).toBeLessThan(0.06);
    expect(off(got, got.motions()[0])).toBeLessThan(0.06);
  });

  it("reads an FBX in centimetres as metres", async () => {
    const got = await read(await exportFbx(await loadCharacter(), source, [walk], { mesh: true }), "hero.fbx").catch((e: unknown) => { throw e; });
    expect(heightOf(got.model)).toBeCloseTo(tall, 1);
    expect(got.motions()).toHaveLength(1);
  });

  it("puts back a skeleton that was saved in the middle of a pose", async () => {
    const got = await read(changed((j) => { j.nodes.find((n) => n.name === "upperarm_l")!.rotation = [0, 0, 0.6, 0.8]; j.nodes.find((n) => n.name === "calf_r")!.rotation = [0.5, 0, 0, Math.sqrt(0.75)]; }));
    expect(said(got)).toContain("in the middle of a pose");
    expect(off(got)).toBeLessThan(0.005);
  });

  it("understands bones without real names, and takes a person's word over its own", async () => {
    const odd = changed((j) => { for (const s of j.skins!) for (const b of s.joints) j.nodes[b]!.name = `n${b}`; });
    const got = await read(odd);
    expect(got.how).toBe("shape");
    expect(off(got, got.motions()[0])).toBeLessThan(0.004);
    const parts = Object.fromEntries(Object.entries(got.source.rig.parts!).map(([p, b]) => [p.replace(/_([lr])$/, (_, s: string) => (s === "l" ? "_r" : "_l")), b]));
    const asked: string[] = [];
    const told = await readModel(pieceOf("odd.glb", new Blob([odd as BlobPart])), [], { remembered: async (key) => { asked.push(key); return parts; } });
    expect(told.how).toBe("given");
    expect(told.source.rig.parts).toEqual(parts);
    expect(asked).toEqual([skeletonKey(got.source.rig)]);
  });

  it("goes by what a VRM file says about its own bones", async () => {
    const parts = partsByName(source.rig);
    const human: Record<string, string> = { hips: "pelvis", spine: "spine1", chest: "spine2", neck: "neck", head: "head" };
    for (const [s, side] of [["l", "left"], ["r", "right"]] as const) Object.assign(human, { [`${side}UpperArm`]: `upperarm_${s}`, [`${side}LowerArm`]: `lowerarm_${s}`, [`${side}Hand`]: `hand_${s}`, [`${side}UpperLeg`]: `thigh_${s}`, [`${side}LowerLeg`]: `calf_${s}`, [`${side}Foot`]: `foot_${s}`, [`${side}LittleProximal`]: `pinky1_${s}` });
    const got = await read(changed((j) => {
      const humanBones = Object.fromEntries(Object.entries(human).map(([k, p]) => [k, { node: j.nodes.findIndex((n) => n.name === parts[p]) }]));
      j.nodes.forEach((n, i) => { if (n.name) n.name = `b${i}`; });
      Object.assign(j, { extensionsUsed: ["VRMC_vrm"], extensions: { VRMC_vrm: { specVersion: "1.0", humanoid: { humanBones } } } });
    }), "hero.vrm");
    expect(got.how).toBe("file");
    const body = new Humanoid(got.source.rig);
    expect(body.missing()).toEqual([]);
    expect(body.find("pinky1_l")).toBeGreaterThan(0);
    expect(off(got)).toBeLessThan(0.005);
  });

  it("takes the skeleton and animation of a file without a body", async () => {
    const got = await read(withoutMeshes(glb), "walking.glb");
    expect(got.hasMesh).toBe(false);
    expect(got.motions().map((m) => [m.name, m.frames])).toEqual([["walking", walk.frames]]);
  });

  it("knows a loop by its ends and its name", async () => {
    expect(walk.loop).toBe(true);
    const named = await read(withoutMeshes(glb), "Fast walk.glb");
    expect(named.motions()[0]!.loop).toBe(true);
    // It ends as it began, but a hit does not repeat.
    expect((await read(withoutMeshes(glb), "Hit.glb")).motions()[0]!.loop).toBe(false);
    // The name says run, but it ends elsewhere.
    const roll = withoutMeshes(await exportGlb(await loadCharacter(), source, [loadLibrary().read("Roll")], { mesh: true }));
    expect((await read(roll, "Run and roll.glb")).motions()[0]!.loop).toBe(false);
  });

  it("does not call a body rigged when only the names of a skeleton are left in its file", async () => {
    const bare = changed((j) => { delete j.skins; for (const n of j.nodes) delete n.skin; for (const m of j.meshes as { primitives: { attributes: Record<string, number> }[] }[]) for (const p of m.primitives) { delete p.attributes.JOINTS_0; delete p.attributes.WEIGHTS_0; } }, withoutAnimations(glb));
    await expect(read(bare)).rejects.toThrow("not fixed to them");
    expect((await openModel(pieceOf("hero.glb", new Blob([bare as BlobPart])))).notes).toEqual([]);
  });
});

/** Recorded movement as most cameras and suits write it. */
const BVH = ((): string => {
  const joint = (name: string, offset: string, ...inside: string[]): string => `JOINT ${name}\n{\nOFFSET ${offset}\nCHANNELS 3 Zrotation Xrotation Yrotation\n${inside.join("\n") || "End Site\n{\nOFFSET 0 5 0\n}"}\n}`;
  const limbs = [["Left", 1], ["Right", -1]] as const;
  const legs: string[] = limbs.map(([s, k]): string => joint(`${s}UpLeg`, `${9 * k} -5 0`, joint(`${s}Leg`, "0 -42 0", joint(`${s}Foot`, "0 -42 0", joint(`${s}Toe`, "0 -6 14")))));
  const arms: string[] = limbs.map(([s, k]): string => joint(`${s}Arm`, `${17 * k} 12 0`, joint(`${s}ForeArm`, `${28 * k} 0 0`, joint(`${s}Hand`, `${26 * k} 0 0`))));
  const joints = 1 + 8 + 6 + 3;
  const frame = (f: number) => [500 + f, 95, 0, ...Array.from({ length: joints * 3 }, (_, i) => (i === 3 * 9 + 5 ? f * 3 : 0))].join(" ");
  return `HIERARCHY\nROOT Hips\n{\nOFFSET 0 0 0\nCHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation\n${legs.join("\n")}\n${joint("Spine", "0 20 0", joint("Neck", "0 28 0", joint("Head", "0 10 0")), ...arms)}\n}\nMOTION\nFrames: 21\nFrame Time: 0.05\n${Array.from({ length: 21 }, (_, f) => frame(f)).join("\n")}\n`;
})();

describe("reading animations", () => {
  it("reads a BVH, in metres, at the app's own speed and in the middle of the stage", async () => {
    const got = await readModelFile(new Blob([BVH]), "take 3.bvh");
    const [motion] = got.motions();
    expect(got.hasMesh).toBe(false);
    expect([motion!.name, motion!.fps, motion!.frames]).toEqual(["take 3", 30, 31]);
    const body = new Humanoid(got.source.rig);
    const pose = sampleMotion(motion!, 0, new Pose(got.source.rig));
    const hips = pose.getWorldPos(body.need("pelvis"));
    expect(hips.y).toBeGreaterThan(0.8);
    expect(hips.y).toBeLessThan(1.1);
    expect(Math.abs(hips.x)).toBeLessThan(0.05);
    const end = sampleMotion({ ...motion!, loop: false }, 30, pose).getWorldPos(body.need("pelvis"));
    expect(end.x - hips.x).toBeCloseTo(0.2, 2);
  });
});

describe("files that cannot be used", () => {
  const start = (file: string, bytes: BlobPart) => readModelFile(new Blob([bytes]), file);
  const bad: [string, () => BlobPart, string][] = [
    ["cut.glb", () => glb.slice(0, 5000), "could not be read"],
    ["words.glb", () => "hello, this is text", "could not be read"],
    ["words.fbx", () => "hello, this is text", "could not be read"],
    ["shape.stl", () => "solid x", "could not be read"],
    ["old.fbx", () => { const b = new Uint8Array(200); b.set(new TextEncoder().encode("Kaydara FBX Binary  ")); new DataView(b.buffer).setUint32(23, 6100, true); return b; }, "FBX 6.1, which is too old"],
    ["old.gltf", () => JSON.stringify({ asset: { version: "1.0" } }), "glTF 1.0"],
    ["part.gltf", () => JSON.stringify({ asset: { version: "2.0" }, buffers: [{ uri: "body.bin", byteLength: 4 }] }), "in another file, which is missing: body.bin"],
  ];
  it.each(bad)("says why %s cannot be read", async (name, bytes, why) => {
    await expect(start(name, bytes())).rejects.toThrow(why);
    await expect(start(name, bytes())).rejects.toThrow(`"${name}"`);
  });

  it("tells a model without a skeleton from one whose bones it does not understand", async () => {
    const statue = await start("statue.obj", "mtllib gold.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n").catch((e: unknown) => e);
    expect(statue).toBeInstanceOf(NeedsSkeleton);
    expect((statue as NeedsSkeleton).source).toBeNull();
    expect((statue as NeedsSkeleton).opened.notes[0]!.text).toContain("gold.mtl");
    const part = await read(changed((j) => { for (const n of j.nodes) if (/_l$/.test(n.name ?? "")) n.name = `x${j.nodes.indexOf(n)}`; for (const n of j.nodes) if (n.name === "thigh_r") n.translation = [0, 0.4, 0]; })).catch((e: unknown) => e);
    expect(part).toBeInstanceOf(NeedsSkeleton);
    expect((part as NeedsSkeleton).source!.rig.size).toBe(source.rig.size);
    expect((part as NeedsSkeleton).matched!.gaps).toContain("upperarm_l");
  });
});

describe("what a model points to", () => {
  it("is never asked of another computer, and is named when it is missing", async () => {
    const pictures = await Pictures.for("hero.gltf", [], []);
    for (const url of ["https://example.com/skin.png", "//example.com/skin.png", "textures/cloth.png"]) expect(pictures.manager.resolveURL(url)).toBe(WHITE);
    for (const url of ["blob:http://127.0.0.1:5190/1", "data:image/png;base64,AA=="]) expect(pictures.manager.resolveURL(url)).toBe(url);
    expect([...pictures.missing]).toEqual(["skin.png", "cloth.png"]);
  });

  it("is found beside it and kept with it", async () => {
    const file = splitGlb(withoutImages(readFileSync(new URL("../public/library/characters/mannequin.glb", import.meta.url))));
    const json = { ...file.json, buffers: [{ uri: "../data/body%20one.bin", byteLength: file.bin.byteLength }] };
    const beside = [pieceOf("pack/data/body one.bin", new Blob([file.bin as BlobPart])), pieceOf("pack/data/other.bin", new Blob(["x"]))];
    const got = await readModel(pieceOf("pack/model/hero.gltf", new Blob([JSON.stringify(json)])), beside);
    expect(got.source.rig.size).toBe(source.rig.size);
    expect(got.used.map((p) => p.path)).toEqual(["pack/data/body one.bin"]);
  });
});

it("guesses a body's size only when what the file says cannot be", () => {
  expect(likelyScale(1.8)).toBe(1);
  expect(likelyScale(180)).toBe(0.01);
  expect(likelyScale(180, 0.01)).toBe(0.01);
  expect(likelyScale(0.5)).toBe(1);
  expect(likelyScale(0.018)).toBe(100);
  expect(likelyScale(70)).toBeCloseTo(0.0254, 6);
});
