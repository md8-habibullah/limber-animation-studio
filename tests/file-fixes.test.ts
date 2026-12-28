import "./files";
import { AnimationClip, type KeyframeTrack, type Object3D, Quaternion, QuaternionKeyframeTrack, Vector3 } from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { beforeAll, describe, expect, it } from "vitest";
import { findBeside, type Piece, pieceOf } from "../src/core/bundle";
import { checkFile } from "../src/core/check";
import { exportGlb } from "../src/core/export";
import { readModel, type ReadOptions } from "../src/core/import";
import { type Motion, withFrames } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { unpackProject } from "../src/core/project";
import { type RigSource, readRig } from "../src/core/rig";
import type { Change } from "../src/core/store";
import { apart, bringRows, projectFile } from "../src/ui/give";
import { loadCharacter, loadLibrary } from "./load";

let model: Object3D;
let source: RigSource;
let walk: Motion;
let jog: Motion;
beforeAll(async () => {
  model = await loadCharacter();
  source = readRig(model);
  walk = loadLibrary().read("Walk_Loop");
  jog = loadLibrary().read("Jog_Fwd_Loop");
});

/** A take that turns an upper arm this far from how it rests, at these moments. */
const take = (name: string, times: number[], turns: number[]): AnimationClip => {
  const bone = model.getObjectByName("upperarm_l")!;
  const values = turns.flatMap((a) => bone.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), a)).toArray());
  return new AnimationClip(name, -1, [new QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, values) as KeyframeTrack]);
};
const read = async (animations: AnimationClip[], options: ReadOptions = {}) => {
  const data = (await new GLTFExporter().parseAsync(model, { binary: true, animations })) as ArrayBuffer;
  return (await readModel(pieceOf("hero.glb", new Blob([data])), [], options)).motions();
};
const names = (motions: readonly Motion[]) => motions.map((m) => m.name);

describe("the takes of a file that is brought in", () => {
  const swing = () => take("Swing", [0, 1], [0, 0.8]);

  it("begin at their first moment, also when cut from a longer timeline", async () => {
    const [late] = await read([take("Late", [2, 3], [0, 0.8])]);
    const [soon] = await read([take("Soon", [0, 1], [0, 0.8])]);
    expect(late!.frames).toBe(31);
    expect([...late!.rot].every((v, i) => Math.abs(v - soon!.rot[i]!) < 1e-4)).toBe(true);
  });
  it("keep a pose of one frame beside an animation, but not the body at rest", async () => {
    expect(names(await read([swing(), take("Raised", [0], [0.8]), take("Still", [0], [0])]))).toEqual(["Swing", "Raised"]);
  });
  it("keep the body at rest when there is nothing else", async () => {
    expect((await read([take("Still", [0], [0])])).map((m) => m.frames)).toEqual([1]);
  });
  it("are all given when the empty ones are asked for too", async () => {
    expect(names(await read([swing(), take("Raised", [0], [0.8]), take("Still", [0], [0])], { empty: true }))).toEqual(["Swing", "Raised", "Still"]);
  });
  it("come in once when the same one is there under two names", async () => {
    expect(names(await read([take("Armature|Walk", [0, 1], [0, 0.8]), take("Walk", [0, 1], [0, 0.8]), swing()]))).toEqual(["Walk", "Swing"]);
  });
  it("get a number when two different ones have one name", async () => {
    expect(names(await read([take("Armature|Walk", [0, 1], [0, 0.8]), take("Walk", [0, 1], [0, -0.5])]))).toEqual(["Walk", "Walk 2"]);
  });
});

describe("checking a written file", () => {
  const written = async (motions: Motion[]) => new Blob([(await exportGlb(model, source, motions, { mesh: true })) as BlobPart]);

  it("finds an animation in which nothing happens", async () => {
    const rest = withFrames(walk, [new Pose(source.rig)], { name: "Rest", loop: false });
    expect(await checkFile(await written([walk, rest]), "out.glb", source.rig, [walk, rest])).toEqual([]);
  });
  it("does not take another animation for a missing one, by its place in the list", async () => {
    const other = { ...walk, name: "Again", pos: walk.pos.map((v, i) => (i % 3 === 0 ? v + 0.3 : v)) };
    const missing = { ...jog, name: "Missing" };
    expect(await checkFile(await written([walk, other]), "out.glb", source.rig, [missing, walk, other])).toEqual(['The animation "Missing" is not in the file.']);
  });
});

describe("a file a model points to", () => {
  // "é" as one sign, and as the two a Mac writes.
  const [one, two] = ["caf\u00e9.png", "cafe\u0301.png"];
  const piece = (path: string): Piece => ({ path, size: 1, open: async () => new Blob(["x"]) });

  it.each([["as two signs by the model", two, one], ["as two signs on disk", one, two]])("is found when its name is written %s", (_, wanted, kept) => {
    for (const path of [`textures/${kept}`, `elsewhere/${kept}`]) expect(findBeside("hero.gltf", `textures/${wanted}`, [piece(path)])?.path).toBe(path);
  });
  it("is found when the model writes the two signs as an address", () => {
    expect(findBeside("hero.gltf", encodeURIComponent(two), [pieceOf(one, new Blob(["x"]))])?.path).toBe(one);
  });
});

it("numbers animations of one name before what makes Godot repeat them", () => {
  const got = apart(["Walk-loop", "walk-loop", "Walk-loop", "Run", "Run"].map((name) => ({ ...walk, name })));
  expect(names(got)).toEqual(["Walk-loop", "walk 2-loop", "Walk 3-loop", "Run", "Run 2"]);
});

describe("a project file", () => {
  it("holds when each thing last changed", async () => {
    const changes: Change[] = [{ table: "motions", id: "a", at: 7 }, { table: "poses", id: "b", at: 8, gone: true }];
    const studio = { now: { character: { id: "c", name: "Hero" }, motion: walk, layers: [], layer: 0 }, store: { all: async () => [], changes: async () => changes } };
    const file = await projectFile(studio as never, { sound: null, video: null } as never);
    expect((unpackProject(new Uint8Array(await file.arrayBuffer())) as { changes: Change[] }).changes).toEqual(changes);
  });

  interface Row { id: string; savedAt: number; name: string }
  /** What is in Limber now: the poses, and when each was last changed or deleted. */
  const kept = (rows: Row[], changes: Change[]) => {
    const put: string[] = [];
    const store = { one: async (_: string, id: string) => rows.find((r) => r.id === id), put: async (_: string, row: Row) => { put.push(row.id); }, changes: async () => changes };
    return { store: store as never, put };
  };
  const row = (id: string, savedAt = 1): Row => ({ id, savedAt, name: `Pose ${id}` });
  const at = (id: string, when: number, gone?: true): Change => ({ table: "poses", id, at: when, ...(gone && { gone }) });

  it("leaves what was changed after it was saved, and brings back what was deleted", async () => {
    const { store, put } = kept([row("later"), row("same"), row("older")], [at("later", 20), at("same", 10), at("older", 5), at("deleted", 30, true)]);
    const poses = ["later", "same", "older", "deleted", "new"].map((id) => row(id));
    expect(await bringRows(store, { poses: poses as never, changes: poses.map((p) => at(p.id, 10)) })).toEqual(["Pose later"]);
    expect(put).toEqual(["older", "deleted", "new"]);
  });
  it("from before changes were written down is compared by when each thing was saved", async () => {
    // The times of changes here say nothing about such a file.
    const { store, put } = kept([row("later", 20), row("same", 10), row("older", 5)], [at("later", 99), at("same", 99), at("older", 99)]);
    expect(await bringRows(store, { poses: ["later", "same", "older", "new"].map((id) => row(id, 10)) as never })).toEqual(["Pose later"]);
    expect(put).toEqual(["older", "new"]);
  });
});
