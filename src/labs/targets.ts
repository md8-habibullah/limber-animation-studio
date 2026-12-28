import unity from "../../engines/unity/LimberImport.cs?raw";
import unreal from "../../engines/unreal/limber_unreal.py?raw";
import godot from "../../engines/godot/limber_godot.gd?raw";
import type { Motion } from "../core/motion";
import type { NameStyle } from "../core/names";

/* Where an animation goes, and what a file has to be like to fit there at once. */

export type ModelFormat = "fbx" | "glb" | "bvh" | "vrma";
export type PictureFormat = "mp4" | "webm" | "png";
export type Format = ModelFormat | PictureFormat;
export const FORMATS = {
  fbx: "FBX", glb: "GLB", bvh: "BVH, the skeleton only", vrma: "VRMA, for VRM avatars", mp4: "MP4 video", webm: "WebM video", png: "PNG pictures",
} as const satisfies Record<Format, string>;
export const isPicture = (f: Format): f is PictureFormat => f === "mp4" || f === "webm" || f === "png";
/** One of these holds the skeleton and no body. */
export const isBare = (f: Format): boolean => f === "bvh" || f === "vrma";

export interface Target {
  readonly label: string;
  /** The first one is the one it takes best. */
  readonly formats: readonly Format[];
  /** Names for the bones of characters that got their skeleton here. Imported ones keep their own. */
  readonly names: NameStyle;
  /** Whether several animations go into a file each. */
  readonly each: boolean;
  readonly pattern: string;
  readonly helper?: { readonly path: string; readonly text: string; readonly about: string };
  /** What to do there, step by step. */
  readonly steps: readonly string[];
}

const ONE = "{name}";
export const TARGETS = {
  unity: {
    label: "Unity", formats: ["fbx"], names: "unity", each: false, pattern: "{character}@{name}",
    helper: { path: "Editor/LimberImport.cs", text: unity, about: "Sets Humanoid, loops and root motion by itself" },
    steps: [
      "Unpack this ZIP and drag the whole folder into the Assets of your project.",
      "Unity sets the Rig to Humanoid (Generic for an animal), and turns loops and root motion on by itself. The file Editor/LimberImport.cs does that. One copy of it in a project is enough.",
      "Drag the model into the scene and its animation onto it.",
    ],
  },
  unreal: {
    label: "Unreal Engine 5", formats: ["fbx"], names: "unreal", each: true, pattern: ONE,
    helper: { path: "limber_unreal.py", text: unreal, about: "Brings all files in, with loops and root motion set" },
    steps: [
      "Unpack this ZIP. In Unreal, open Edit, Plugins and switch on the Python Editor Script Plugin.",
      "Choose Tools, Execute Python Script, and pick limber_unreal.py. Everything appears in Content/Limber.",
      "If the files hold only animations, first select the skeleton they belong to in the Content Browser.",
      "Without the script: drag the character's FBX into the Content Browser first, then the animations, and choose its skeleton for them.",
      "To use an animation on Manny or Quinn: right-click it and choose Retarget Animations.",
    ],
  },
  unreal4: {
    label: "Unreal Engine 4", formats: ["fbx"], names: "unreal", each: true, pattern: ONE,
    helper: { path: "limber_unreal.py", text: unreal, about: "Brings all files in, with root motion set" },
    steps: [
      "Unpack this ZIP. In Unreal, open Edit, Plugins and switch on the Python Editor Script Plugin.",
      "Choose File, Execute Python Script, and pick limber_unreal.py. Everything appears in Content/Limber.",
      "If the files hold only animations, first select the skeleton they belong to in the Content Browser.",
      "Without the script: drag the character's FBX into the Content Browser first, then the animations, and choose its skeleton for them.",
    ],
  },
  godot: {
    label: "Godot 4", formats: ["glb"], names: "godot", each: false, pattern: ONE,
    helper: { path: "limber_godot.gd", text: godot, about: "Puts the animations of all files into one library" },
    steps: [
      "Unpack this ZIP and copy the whole folder into your project. Godot imports it by itself, with loops as loops.",
      "Drag the GLB into a scene. Its AnimationPlayer holds the animations.",
      "To use them on other characters: open limber_godot.gd in the script editor and choose File, Run. Then load animations.res in the AnimationPlayer of the other character, under Animation, Manage Animations.",
    ],
  },
  blender: { label: "Blender", formats: ["glb", "fbx", "bvh"], names: "own", each: false, pattern: ONE, steps: ["In Blender, choose File, Import, and there glTF 2.0 for a GLB. Each animation is an action."] },
  maya: { label: "Maya", formats: ["fbx", "bvh"], names: "own", each: true, pattern: ONE, steps: ["In Maya, set the frame rate first (Windows, Settings, Preferences, Settings, Time). Then choose File, Import."] },
  web: { label: "A web page", formats: ["glb"], names: "own", each: false, pattern: ONE, steps: ["Load the GLB with three.js, Babylon.js or model-viewer."] },
  vrm: { label: "VRM avatars (VTubing, VRoid)", formats: ["vrma", "bvh"], names: "vrm", each: true, pattern: ONE, steps: ["Open the VRMA in any program for VRM avatars. It fits itself to the avatar."] },
  video: { label: "Just to watch or post", formats: ["mp4", "webm", "png"], names: "own", each: false, pattern: ONE, steps: [] },
  other: { label: "Something else", formats: ["fbx", "glb", "bvh", "vrma", "mp4", "webm", "png"], names: "own", each: false, pattern: ONE, steps: ["The model faces +Z with +Y up. FBX and BVH count in centimetres, GLB in metres."] },
} as const satisfies Record<string, Target>;
export type TargetId = keyof typeof TARGETS;
export const TARGET_IDS = Object.keys(TARGETS) as TargetId[];

export const PATTERN_WORDS = ["name", "character", "n", "fps", "for"] as const;
/** A file's name from a pattern such as `{character}@{name}`, with only signs that every system takes. */
export function fileFrom(pattern: string, words: Readonly<Record<(typeof PATTERN_WORDS)[number], string | number>>): string {
  return fileName(pattern.replace(/\{(\w+)\}/g, (all, word: string) => (word in words ? String(words[word as "name"]) : all)));
}
export const fileName = (name: string): string => name.trim().replace(/[^\p{L}\p{M}\p{N}_@-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 120) || "animation";

/** Godot tells a loop by the end of its name, and takes that part off again. */
export const godotName = (m: Motion): string => {
  const plain = m.name.replace(/[-_ ]?(?:loop|cycle)$/i, "").trim() || "Animation";
  return m.loop ? `${plain}-loop` : plain;
};

export interface SheetItem { readonly file: string; readonly character: boolean; readonly clips: readonly Motion[] }
/** What the helpers read: which files there are and how each animation is meant. */
export function sheetOf(target: TargetId, character: string, person: boolean, root: string | null, still: (m: Motion) => boolean, files: readonly SheetItem[]): string {
  return JSON.stringify({
    made_with: "Limber", target, character, person, root: root ?? "",
    files: files.map((f) => ({ file: f.file, character: f.character, clips: f.clips.map((m) => ({ name: m.name, loop: m.loop, on_the_spot: still(m), fps: m.fps, frames: m.frames })) })),
  }, null, 2);
}

export function readmeOf(target: TargetId, files: readonly SheetItem[]): string {
  const { label, steps } = TARGETS[target] as Target;
  return [
    `Files from Limber for ${label}`, "",
    ...files.map((f) => `- ${f.file}: ${f.clips.length ? `${f.character ? "the character with " : ""}${f.clips.map((c) => c.name).join(", ")}` : "the character"}`), "",
    ...steps.map((s, i) => `${i + 1}. ${s}`), "",
    "If something looks wrong there, note the program's version and what you see.", "",
  ].join("\r\n");
}
