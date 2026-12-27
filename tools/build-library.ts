/*
 * Builds public/library from Quaternius's two free packs.
 * Run: npm run library -- <folder holding the unpacked packs>
 */
import { copyFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { type LibraryClip, packMotion } from "../src/core/library";
import { type Motion, motionFromClip, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { type Rig, readRig } from "../src/core/rig";
import { closeLoop } from "../src/labs/physics";
import { withoutAnimations, withoutMeshes } from "./glb";

const CATEGORIES: [string, RegExp][] = [
  ["Moving", /^(Walk|Jog|Sprint|Crouch_Fwd|Swim_Fwd|Roll|Slide|ClimbUp|Zombie_Walk|Push)/],
  ["Jumping", /Jump/],
  ["Fighting", /^(Sword|Punch|Melee|Pistol|Shield|Hit|Spell|Overhand|Zombie_Scratch|Idle_Shield|Death)/],
  ["Standing", /^(Idle|Crouch_Idle|Swim_Idle|Zombie_Idle|A_TPose|Yes)/],
  ["Doing", /./],
];
const WORDS: Record<string, string> = { Fwd: "forward", Rec: "recovery", "01": "", "1m": "1 m", No: "shaking head", Yes: "Nodding" };

function nameOf(id: string): string {
  if (id === "A_TPose") return "T-pose";
  const words = id.replace(/_Loop$/, "").split("_").map((w) => WORDS[w] ?? w)
    .flatMap((w) => w.replace(/([a-z])([A-Z])/g, "$1 $2").split(" ")).filter(Boolean);
  return words.map((w, i) => (i === 0 ? w[0]!.toUpperCase() + w.slice(1) : w.length === 1 ? w : w.toLowerCase())).join(" ");
}

const sameRig = (a: Rig, b: Rig) => a.size === b.size && a.bones.every((x, i) =>
  x.name === b.bones[i]!.name && x.parent === b.bones[i]!.parent && x.restPos.every((v, k) => Math.abs(v - b.bones[i]!.restPos[k]!) < 1e-3));

function travelOf(rig: Rig, m: Motion): number {
  const ends = [0, m.frames - 1].map((f) => sampleMotion({ ...m, loop: false }, f, new Pose(rig)).getWorldPos(rig.need("pelvis")).setY(0));
  return Math.round(ends[0]!.distanceTo(ends[1]!) * 100) / 100;
}

export async function build(packs: string, out: string): Promise<string> {
  const files = globSync("**/UAL?_Standard_RM.glb", { cwd: packs }).sort();
  if (files.length !== 2) throw new Error(`Expected the two packs' _RM.glb files under ${packs}, found ${files.length}.`);
  mkdirSync(resolve(out, "characters"), { recursive: true });
  let rig: Rig | undefined;
  const clips: LibraryClip[] = [];
  const pieces: Uint8Array[] = [];
  let at = 0;
  for (const [n, file] of files.entries()) {
    const raw = readFileSync(resolve(packs, file));
    if (n === 0) writeFileSync(resolve(out, "characters/mannequin.glb"), withoutAnimations(raw));
    const bare = withoutMeshes(raw);
    const gltf = await new GLTFLoader().parseAsync(bare.buffer as ArrayBuffer, "");
    const source = readRig(gltf.scene);
    rig ??= source.rig;
    if (!sameRig(rig, source.rig)) throw new Error("The two packs do not share a skeleton.");
    for (const clip of gltf.animations) {
      if (clips.some((c) => c.id === clip.name)) continue;
      let motion = motionFromClip(clip, source, 30, /_Loop$/.test(clip.name));
      if (motion.loop) motion = closeLoop(rig, motion);
      const { data, moving } = packMotion(motion, rig);
      clips.push({
        id: clip.name, name: nameOf(clip.name), category: CATEGORIES.find(([, r]) => r.test(clip.name))![0],
        pack: `Universal Animation Library${n ? " 2" : ""}`, frames: motion.frames, fps: 30, loop: motion.loop,
        travels: travelOf(rig, motion), at, moving,
      });
      pieces.push(data);
      at += data.length;
    }
  }
  const bin = new Uint8Array(at);
  pieces.forEach((p, i) => bin.set(p, clips[i]!.at));
  writeFileSync(resolve(out, "library.bin"), bin);
  writeFileSync(resolve(out, "library.json"), JSON.stringify({ bones: rig!.bones, clips }));
  const [woman] = globSync("**/Mannequin_F.glb", { cwd: packs });
  if (!woman) throw new Error("Mannequin_F.glb is missing from the second pack.");
  copyFileSync(resolve(packs, woman), resolve(out, "characters/mannequin-f.glb"));
  return `${clips.length} animations, ${(at / 1e6).toFixed(1)} MB, ${rig!.size} bones`;
}
