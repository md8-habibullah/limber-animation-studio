import "../../tests/files";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Object3D, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { spaceOf } from "../../src/core/check";
import { copyIn } from "../../src/core/export";
import { Humanoid } from "../../src/core/humanoid";
import { Library, type LibraryIndex } from "../../src/core/library";
import { type Motion, sampleMotion } from "../../src/core/motion";
import { Pose } from "../../src/core/pose";
import { readRig, type RigSource } from "../../src/core/rig";
import { namesFor } from "../../src/core/names";
import { ANIMALS, buildAnimal, gaitMotion, NATURAL } from "../../src/labs/animals";
import type { ModelFormat, TargetId } from "../../src/labs/targets";
import { modelFiles, type PackSet, setFor } from "../../src/ui/give";
import type { Studio } from "../../src/ui/studio";
import { withoutImages } from "../glb";

/* Writes the files Limber gives out for each program, and beside them what has to be seen when they are opened there. */

const root = new URL("../../public/library/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));

interface Cast { readonly name: string; readonly model: Object3D; readonly source: RigSource; readonly own: boolean; readonly motions: readonly Motion[] }

async function cast(): Promise<Record<string, Cast>> {
  const data = read("library.bin");
  const library = new Library(JSON.parse(read("library.json").toString()) as LibraryIndex, new DataView(data.buffer, data.byteOffset, data.byteLength));
  const person = async (id: string) => (await new GLTFLoader().parseAsync(withoutImages(read(`characters/${id}.glb`)).buffer as ArrayBuffer, "")).scene;
  const model = await person("mannequin");
  const horse = buildAnimal(ANIMALS.horse!);
  const own = readRig(horse);
  return {
    person: { name: "Mannequin", model, source: readRig(model), own: true, motions: ["Walk_Loop", "Roll", "Sword_Attack"].map((id) => library.read(id)) },
    horse: { name: "Horse", model: horse, source: own, own: false, motions: [gaitMotion(own.rig, ANIMALS.horse!, { ...NATURAL, gait: "trot", travel: true, strides: 2 }).motion] },
  };
}

/** The sets of files to make: who, for which program, and what is set differently from its usual choice. */
const SETS: readonly (readonly [who: string, target: TargetId, change?: Partial<PackSet>])[] = [
  ["person", "unity"], ["person", "unreal"], ["person", "godot"], ["person", "blender"], ["person", "maya"], ["person", "vrm"],
  ["person", "blender", { format: "fbx" }], ["person", "blender", { format: "bvh" as ModelFormat, mesh: false }],
  ["person", "godot", { each: true }], ["person", "blender", { mesh: false }], ["person", "other", { format: "fbx", names: "mixamo", mesh: false }],
  ["horse", "blender"], ["horse", "godot"], ["horse", "blender", { format: "fbx" }],
];

export async function make(folder: string): Promise<string[]> {
  const people = await cast();
  const made: object[] = [];
  const wrong: string[] = [];
  for (const [n, [who, target, change]] of SETS.entries()) {
    const c = people[who]!;
    const { rig } = c.source;
    const studio = { character: c, rig, body: new Humanoid(rig) } as unknown as Studio;
    const set = { ...setFor(studio, target), ...change };
    const pack = await modelFiles(studio, c.name, c.motions, set);
    wrong.push(...pack.wrong);
    const id = `${String(n + 1).padStart(2, "0")}_${who}_${target}`;
    for (const [path, data] of Object.entries(pack.files)) {
      const at = join(folder, id, path);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, data);
    }
    const names = namesFor(rig, set.names);
    const body = new Humanoid(rig);
    const known = set.format === "vrma" || set.format === "bvh" ? rig.bones.map((_, i) => rig.isUnder(i, body.need("pelvis")) && (set.format === "bvh" || names[i] !== rig.bones[i]!.name)) : rig.bones.map(() => true);
    made.push({
      id, target, who, format: set.format, mesh: set.mesh, files: Object.keys(pack.files).filter((f) => f.endsWith(set.format)),
      clips: c.motions.map((m) => ({
        name: m.name, loop: m.loop, fps: m.fps, frames: m.frames,
        seen: [0, Math.floor((m.frames - 1) / 2), m.frames - 1].map((frame) => {
          const pose = sampleMotion({ ...m, loop: false }, frame, new Pose(rig));
          const box = set.mesh ? spaceOf(copyIn(c.model, c.source, true, pose)) : null;
          return { frame, bones: Object.fromEntries(rig.bones.flatMap((_, i) => (known[i] ? [[names[i]!, pose.getWorldPos(i, new Vector3()).toArray().map((v) => Number(v.toFixed(5)))]] : []))), ...(box && { low: box.min.toArray(), high: box.max.toArray() }) };
        }),
      })),
    });
  }
  writeFileSync(join(folder, "expected.json"), JSON.stringify(made));
  return wrong;
}
