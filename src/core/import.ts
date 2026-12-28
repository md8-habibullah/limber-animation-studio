import { type AnimationClip, Bone, Box3, Color, Group, type KeyframeTrack, type Loader, type LoadingManager, MathUtils, Matrix4, type Mesh, type Object3D, Quaternion, type SkinnedMesh, SRGBColorSpace, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { type GLTF, GLTFLoader, type GLTFParser } from "three/addons/loaders/GLTFLoader.js";
import { baseOf, endingOf, findBeside, type Piece, pieceOf, stemOf } from "./bundle";
import { Humanoid } from "./humanoid";
import { joinLooseFeet, jointStiffLegs } from "./loose";
import { type Matched, matchParts, type Parts, skeletonKey } from "./match";
import { type Motion, motionFromClip, repeats, sampleMotion, writeFrame } from "./motion";
import { dressByName, inBrowser, mendMaterials, namesIn, Pictures, unpackTextures } from "./pictures";
import { Pose } from "./pose";
import { Rig, type RigSource, readRig } from "./rig";

/** One line of what was found in a file, what was put right, and what is missing. */
export interface Note {
  readonly kind: "found" | "fixed" | "missing";
  readonly text: string;
}

/** A file as it was opened, before anyone asks whether it can move. */
export interface Opened {
  readonly name: string;
  readonly model: Group;
  readonly clips: readonly AnimationClip[];
  readonly notes: Note[];
  /** The files beside it that it used, which must be kept with it. */
  readonly used: readonly Piece[];
  /** How many metres one step in the file is. */
  readonly unit: number;
}
export interface ReadModel extends Opened {
  readonly source: RigSource;
  readonly hasMesh: boolean;
  /** How the parts of the body were found. */
  readonly how: "file" | "names" | "shape" | "given";
  motions(): Motion[];
}

/** A model that can be shown but not moved, because it has no skeleton, or one that is not understood yet. */
export class NeedsSkeleton extends Error {
  constructor(message: string, readonly opened: Opened, readonly source: RigSource | null, readonly matched: Matched | null) {
    super(message);
  }
  get model(): Group { return this.opened.model; }
}

export interface ReadOptions {
  /** Which bone is which part, when a person has said so. */
  readonly parts?: Parts | undefined;
  /** Looks up an answer given before for the same skeleton. */
  readonly remembered?: (key: string) => Promise<Parts | undefined>;
  /** Also gives the takes in which nothing happens. */
  readonly empty?: boolean;
}

interface Raw { scene: Object3D; clips: AnimationClip[]; parts?: Parts; unit?: number; notes?: Note[] }
/** The name of the error when a part of the app could not be loaded, so the file is not to blame. */
export const PART_MISSING = "PartMissing";

type Gltf = { extensionsUsed?: string[]; extensions?: Record<string, unknown>; buffers?: { uri?: string }[]; images?: { uri?: string }[]; asset?: { version?: string } };

const words = (all: readonly string[], most = 4) => (all.length > most ? `${all.slice(0, most).join(", ")} and ${all.length - most} more` : all.join(", "));
/** For Node, which cannot draw: every picture is an empty one. */
const blank = { load: (_: string, done?: (t: Texture) => void) => { const t = new Texture(); done?.(t); return t; }, setPath() { return this; }, setCrossOrigin() { return this; }, path: "" } as unknown as Loader;

/** Many older Sketchfab files keep their colors in a form that three.js no longer reads. */
const oldColors = (parser: GLTFParser) => ({
  name: "KHR_materials_pbrSpecularGlossiness",
  async extendMaterialParams(index: number, params: Record<string, unknown>) {
    const from = parser.json.materials[index].extensions?.KHR_materials_pbrSpecularGlossiness as { diffuseFactor?: number[]; diffuseTexture?: { index: number }; glossinessFactor?: number } | undefined;
    if (!from) return;
    const [r, g, b, a] = from.diffuseFactor ?? [1, 1, 1, 1];
    params.color = new Color(r, g, b);
    params.opacity = a;
    params.metalness = 0;
    params.roughness = 1 - (from.glossinessFactor ?? 1) * 0.7;
    if (from.diffuseTexture) await parser.assignTexture(params, "map", from.diffuseTexture, SRGBColorSpace);
  },
});

function jsonOf(data: ArrayBuffer, kind: string): Gltf {
  if (kind === "gltf" && new Uint8Array(data)[0] !== 0x67) return JSON.parse(new TextDecoder().decode(data)) as Gltf;
  const v = new DataView(data);
  if (v.getUint32(0, true) !== 0x46546c67) throw new Error("It is not a GLB file.");
  if (v.getUint32(4, true) < 2) return { asset: { version: "1.0" } };
  return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, v.getUint32(12, true)))) as Gltf;
}

const VRM: Record<string, string> = {
  hips: "pelvis", neck: "neck", head: "head", shoulder: "clavicle", upperarm: "upperarm", lowerarm: "lowerarm", hand: "hand", upperleg: "thigh", lowerleg: "calf", foot: "foot", toes: "toe",
};
/** The part of the body that a VRM file's own name for a bone means. */
function partOfVrm(name: string, modern: boolean): string | null {
  const [, side, rest] = /^(left|right)?(.+)$/i.exec(name)!;
  const s = side ? `_${side[0]!.toLowerCase()}` : "";
  const word = rest!.toLowerCase();
  const finger = /^(thumb|index|middle|ring|little)(metacarpal|proximal|intermediate|distal)$/.exec(word);
  if (finger) {
    const steps = finger[1] === "thumb" && modern ? ["metacarpal", "proximal", "distal"] : ["proximal", "intermediate", "distal"];
    const n = steps.indexOf(finger[2]!);
    return n < 0 ? null : `${finger[1] === "little" ? "pinky" : finger[1]}${n + 1}${s}`;
  }
  const spine = ["spine", "chest", "upperchest"].indexOf(word);
  if (spine >= 0) return `spine${spine + 1}`;
  return VRM[word] ? VRM[word] + s : null;
}

async function partsInFile(gltf: GLTF, json: Gltf): Promise<Parts | undefined> {
  const ext = json.extensions ?? {};
  type Human = { humanoid?: { humanBones?: unknown } };
  const bones: [string, number][] = [];
  const modern = (ext.VRMC_vrm ?? ext.VRMC_vrm_animation) as Human | undefined;
  if (modern?.humanoid?.humanBones) for (const [k, v] of Object.entries(modern.humanoid.humanBones as Record<string, { node: number }>)) bones.push([k, v.node]);
  else for (const b of ((ext.VRM as Human | undefined)?.humanoid?.humanBones ?? []) as { bone: string; node: number }[]) bones.push([b.bone, b.node]);
  if (!bones.length) return undefined;
  const parts: Record<string, string> = {};
  for (const [name, node] of bones) {
    const part = partOfVrm(name, Boolean(modern));
    if (part) parts[part] = ((await gltf.parser.getDependency("node", node)) as Object3D).name;
  }
  return parts;
}

async function readGltf(data: ArrayBuffer, piece: Piece, beside: readonly Piece[], pictures: Pictures): Promise<Raw> {
  const json = jsonOf(data, endingOf(piece.path));
  if (json.asset?.version?.startsWith("1")) throw new Error("It uses glTF 1.0, which is no longer read. Open it in Blender and export it again.");
  const lost = (json.buffers ?? []).map((b) => b.uri).filter((u) => u && !u.startsWith("data:") && !findBeside(piece.path, u, beside)) as string[];
  if (lost.length) throw new Error(`It keeps its shape in another file, which is missing: ${words(lost.map(baseOf))}. Bring in the whole folder or the ZIP file.`);
  const uses = (name: string) => json.extensionsUsed?.includes(name) ?? false;
  const loader = new GLTFLoader(pictures.manager).register(oldColors as never);
  const closing: (() => void)[] = [];
  if (!inBrowser) for (const name of ["no-pictures", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: () => Promise.resolve(new Texture()) }) as never);
  if (uses("EXT_meshopt_compression") || uses("KHR_meshopt_compression")) loader.setMeshoptDecoder((await import("three/addons/libs/meshopt_decoder.module.js")).MeshoptDecoder);
  if (uses("KHR_draco_mesh_compression")) {
    if (!inBrowser) throw new Error("It uses Draco compression, which can only be read in the app's window.");
    const draco = new (await import("three/addons/loaders/DRACOLoader.js")).DRACOLoader();
    loader.setDRACOLoader(draco);
    closing.push(() => draco.dispose());
  }
  if (uses("KHR_texture_basisu") && inBrowser) {
    const [{ KTX2Loader }, { WebGLRenderer }] = await Promise.all([import("three/addons/loaders/KTX2Loader.js"), import("three")]);
    const renderer = new WebGLRenderer();
    const ktx2 = new KTX2Loader(pictures.manager).detectSupport(renderer);
    loader.setKTX2Loader(ktx2);
    closing.push(() => { ktx2.dispose(); renderer.dispose(); renderer.forceContextLoss(); });
  }
  try {
    const gltf = await loader.parseAsync(data, "");
    const parts = await partsInFile(gltf, json);
    const notes: Note[] = [];
    if (uses("VRMC_springBone") || (json.extensions?.VRM as { secondaryAnimation?: { boneGroups?: unknown[] } } | undefined)?.secondaryAnimation?.boneGroups?.length) notes.push({ kind: "missing", text: "Its hair and clothes are set to swing. Limber keeps them still for now." });
    return { scene: gltf.scene, clips: gltf.animations, notes, ...(parts && { parts }) };
  } finally {
    for (const close of closing) close();
  }
}

async function readFbx(data: ArrayBuffer, manager: LoadingManager): Promise<Raw> {
  const head = new TextDecoder("latin1").decode(new Uint8Array(data, 0, Math.min(2000, data.byteLength)));
  const version = head.startsWith("Kaydara FBX Binary") ? new DataView(data).getUint32(23, true) : Number(/FBXVersion:\s*(\d+)/.exec(head)?.[1] ?? 0);
  if (version && version < 7000) throw new Error(`It was saved as FBX ${version / 1000}, which is too old to read here. Open it in Blender or Autodesk's free FBX Converter and save it as FBX 2013 or later.`);
  const scene = new FBXLoader(manager).parse(data, "");
  return { scene, clips: scene.animations, unit: (Number(scene.userData.unitScaleFactor) || 1) / 100 };
}

async function readObj(data: ArrayBuffer, piece: Piece, beside: readonly Piece[], manager: LoadingManager): Promise<Raw> {
  const [{ OBJLoader }, { MTLLoader }] = await Promise.all([import("three/addons/loaders/OBJLoader.js"), import("three/addons/loaders/MTLLoader.js")]);
  const text = new TextDecoder().decode(data);
  const loader = new OBJLoader(manager);
  const notes: Note[] = [];
  const named = [...text.matchAll(/^mtllib\s+(.+?)\s*$/gm)].map((m) => m[1]!);
  // A file with the model's own name serves when the one it asks for was renamed.
  const found = [...named, `${stemOf(piece.path)}.mtl`].map((n) => findBeside(piece.path, n, beside)).find(Boolean);
  if (found) {
    const colors = new MTLLoader(manager).parse(new TextDecoder().decode(await (await found.open()).arrayBuffer()), "");
    colors.preload();
    loader.setMaterials(colors);
    const scene = loader.parse(text);
    return { scene, clips: [], notes, ...{ used: [found] } } as Raw;
  }
  if (named.length) notes.push({ kind: "missing", text: `Its colors are in ${words(named.map(baseOf))}, which was not brought in with it.` });
  return { scene: loader.parse(text), clips: [], notes };
}

async function readBvh(data: ArrayBuffer): Promise<Raw> {
  const { BVHLoader } = await import("three/addons/loaders/BVHLoader.js");
  const { skeleton, clip } = new BVHLoader().parse(new TextDecoder().decode(data));
  clip.name = "";
  const scene = new Group();
  scene.add(skeleton.bones[0]!);
  return { scene, clips: [clip] };
}

async function raw(piece: Piece, data: ArrayBuffer, beside: readonly Piece[], pictures: Pictures): Promise<Raw> {
  const { manager } = pictures;
  switch (endingOf(piece.path)) {
    case "glb": case "gltf": case "vrm": case "vrma": return readGltf(data, piece, beside, pictures);
    case "fbx": return readFbx(data, manager);
    case "obj": return readObj(data, piece, beside, manager);
    case "bvh": return readBvh(data);
    case "dae": {
      const read = new (await import("three/addons/loaders/ColladaLoader.js")).ColladaLoader(manager).parse(new TextDecoder().decode(data), "");
      if (!read) throw new Error("It is not a Collada file.");
      return { scene: read.scene, clips: read.scene.animations };
    }
    case "usdz": case "usda": case "usdc": case "usd": {
      const scene = new (await import("three/addons/loaders/USDLoader.js")).USDLoader(manager).parse(data) as Group;
      return { scene, clips: scene.animations };
    }
    default: throw new Error("This kind of file is not known here.");
  }
}

const each = (from: Object3D, visit: (o: Object3D) => void) => { const all: Object3D[] = []; from.traverse((o) => { all.push(o); }); all.forEach(visit); };

/** Takes out what is no part of the body: lamps, cameras and the simpler copies made for far away. */
function tidy(scene: Object3D, notes: Note[]): void {
  const extra: Object3D[] = [];
  const copies: Object3D[] = [];
  const nearest = new Set<string>();
  const level = (name: string) => /^(.*?)[_\- ]?LOD[_\- ]?(\d)\b.*$/i.exec(name);
  each(scene, (o) => { const l = (o as Mesh).isMesh ? level(o.name) : null; if (l && l[2] === "0") nearest.add(l[1]!.toLowerCase()); });
  each(scene, (o) => {
    if ((o as unknown as { isLight?: boolean }).isLight || (o as unknown as { isCamera?: boolean }).isCamera) extra.push(o);
    const l = (o as Mesh).isMesh ? level(o.name) : null;
    if (l && l[2] !== "0" && nearest.has(l[1]!.toLowerCase())) copies.push(o);
    const skin = o as SkinnedMesh;
    if (skin.isSkinnedMesh && skin.geometry.getAttribute("skinWeight")) skin.normalizeSkinWeights();
  });
  for (const o of [...extra, ...copies]) if (!o.children.length) o.removeFromParent();
  if (copies.length) notes.push({ kind: "fixed", text: "It holds simpler copies of itself for far away. Only the best one is kept." });
}

const nodeOf = (track: KeyframeTrack) => { const name = track.name.slice(0, track.name.lastIndexOf(".")); return name.split("/").pop()!; };
const kindOf = (track: KeyframeTrack) => track.name.slice(track.name.lastIndexOf(".") + 1);
const varies = (t: KeyframeTrack) => { const n = t.getValueSize(); return t.values.some((v, i) => Math.abs(v - t.values[i % n]!) > 1e-4); };

/** Makes a bone of a plain node, since some files move a body by nodes that are not marked as bones. */
function boneFrom(o: Object3D): Bone {
  const bone = new Bone();
  // Animations find a node without a name by its id.
  Object.assign(bone, { uuid: o.uuid });
  const { parent } = o;
  const at = parent!.children.indexOf(o);
  if ((o as Mesh).isMesh) {
    bone.name = o.name;
    bone.position.copy(o.position);
    bone.quaternion.copy(o.quaternion);
    bone.scale.copy(o.scale);
    o.removeFromParent();
    parent!.add(bone);
    o.position.set(0, 0, 0);
    o.quaternion.identity();
    o.scale.set(1, 1, 1);
    bone.add(...[...o.children], o);
    o.name = `${o.name}_mesh`;
    Object.assign(o, { uuid: MathUtils.generateUUID() });
  } else {
    bone.copy(o as Bone, false);
    if (o.children.length) bone.add(...[...o.children]);
    o.removeFromParent();
    parent!.add(bone);
  }
  parent!.children.splice(at, 0, parent!.children.pop()!);
  return bone;
}

/** Finds everything that moves like a bone, and gives each one a name of its own. */
function wakeBones(scene: Object3D, clips: readonly AnimationClip[], notes: Note[]): void {
  const moving = new Set(clips.flatMap((c) => c.tracks.filter((t) => /^(position|quaternion)$/.test(kindOf(t)) && varies(t)).map(nodeOf)));
  const isBone = (o: Object3D) => Boolean((o as Bone).isBone);
  let bones = 0;
  each(scene, (o) => { if (isBone(o)) bones++; });
  const could = (o: Object3D) => o !== scene && !isBone(o) && Boolean(o.name) && !(o as SkinnedMesh).isSkinnedMesh;
  const body = () => {
    const nodes: Object3D[] = [];
    each(scene, (o) => { if (o !== scene && o.name && !nodes.some((n) => n.name === o.name)) nodes.push(o); });
    scene.updateMatrixWorld(true);
    const at = new Map(nodes.map((o, i) => [o, i]));
    const up = (o: Object3D): number => { for (let p = o.parent; p; p = p.parent) if (at.has(p)) return at.get(p)!; return -1; };
    const rig = new Rig(nodes.map((o) => {
      const parent = up(o);
      const v = new Vector3().setFromMatrixPosition(o.matrixWorld);
      if (parent >= 0) v.sub(new Vector3().setFromMatrixPosition(nodes[parent]!.matrixWorld));
      return { name: o.name, parent, restPos: [v.x, v.y, v.z] as const, restRot: [0, 0, 0, 1] as const };
    }));
    return matchParts(rig);
  };
  if (!bones) {
    const match = body();
    if (moving.size || !match.gaps.length) {
      const named = new Set(Object.values(match.parts));
      each(scene, (o) => { if (could(o) && (!(o as Mesh).isMesh || moving.has(o.name) || named.has(o.name))) boneFrom(o); });
    }
  } else {
    named(scene);
    if (joinLooseFeet(scene, clips)) notes.push({ kind: "fixed", text: "Its feet hung from nothing, so they were joined to its legs." });
    const known = () => !matchParts(readRig(scene).rig).gaps.length;
    if (!known() && !(jointStiffLegs(scene, clips) && known())) {
      const match = body();
      if (!match.gaps.length) { const names = new Set(Object.values(match.parts)); each(scene, (o) => { if (could(o) && (!(o as Mesh).isMesh || names.has(o.name))) boneFrom(o); }); }
    }
  }
  // Some files move a whole body by the node its skeleton hangs from.
  each(scene, (o) => { if (could(o) && moving.has(o.name) && !(o as Mesh).isMesh && has(o, "isBone")) boneFrom(o); });
  named(scene);
  const ids = new Map<string, string>();
  scene.traverse((o) => { if (isBone(o)) ids.set(o.uuid, o.name); });
  for (const c of clips) for (const t of c.tracks) { const name = ids.get(nodeOf(t)); if (name) t.name = `${name}.${kindOf(t)}`; }
}

function named(scene: Object3D): Object3D {
  const taken = new Set<string>();
  scene.traverse((o) => {
    if (!(o as Bone).isBone || ((o.parent as Bone | null)?.isBone && o.parent!.name === o.name)) return;
    const base = o.name || "Bone";
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
    taken.add(name);
    // three.js's FBX reader's copies follow their original by name.
    for (const kid of o.children) if ((kid as Bone).isBone && kid.name === o.name && o.name) kid.name = name;
    o.name = name;
  });
  return scene;
}

/**
 * Stands the skeleton the way its skin was bound to it. Files often hold the first frame of an
 * animation instead, which would make every pose lean by that much. Gives back whether it changed.
 */
function toBindPose(scene: Object3D): boolean {
  scene.updateMatrixWorld(true);
  const want = new Map<Object3D, Matrix4>();
  const [p, q, s, p2, q2, s2] = [new Vector3(), new Quaternion(), new Vector3(), new Vector3(), new Quaternion(), new Vector3()];
  /** How far two placings differ: the turn between them, and how unlike their sizes are. */
  const apart = (a: Matrix4, b: Matrix4) => { a.decompose(p, q, s); b.decompose(p2, q2, s2); return { turn: q.angleTo(q2), size: Math.abs(Math.log(s.x / s2.x)), way: p.distanceTo(p2) }; };
  const box = new Box3().setFromObject(scene);
  const tall = box.isEmpty() ? 1 : box.getSize(new Vector3()).length();
  let moved = false;
  const skins: SkinnedMesh[] = [];
  scene.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh && (o as SkinnedMesh).skeleton) skins.push(o as SkinnedMesh); });
  for (const mesh of skins) {
    const { bones, boneInverses } = mesh.skeleton;
    if (!bones.length || boneInverses.some((m) => Math.abs(m.determinant()) < 1e-12)) return false;
    const set = new Set<Object3D>(bones);
    const inSet = (o: Object3D) => { for (let u = o.parent; u; u = u.parent) if (set.has(u)) return true; return false; };
    const placed = bones.map((b, i) => b.matrixWorld.clone().multiply(boneInverses[i]!));
    const top = Math.max(0, bones.findIndex((b) => !inSet(b)));
    const same = placed.every((m) => { const d = apart(m, placed[top]!); return d.turn < 0.02 && d.size < 0.02 && d.way < tall * 0.01; });
    let base = placed[top]!;
    if (!same) {
      moved = true;
      // The body as a whole should not lean with its first bone, so a still placing is used if one is near.
      const still = [new Matrix4(), mesh.matrixWorld, bones[top]!.parent?.matrixWorld ?? new Matrix4()].map((m) => ({ m, d: apart(m, placed[top]!) })).filter((x) => x.d.turn < 0.9 && x.d.size < 0.05).sort((a, b) => a.d.turn - b.d.turn)[0];
      if (still) base = still.m.clone();
    }
    for (const [i, b] of bones.entries()) {
      const to = same ? b.matrixWorld.clone() : base.clone().multiply(boneInverses[i]!.clone().invert());
      const was = want.get(b);
      if (was) { const d = apart(was, to); if (d.turn > 0.02 || d.way > tall * 0.01) return false; }
      else want.set(b, to);
    }
  }
  if (!moved) return false;
  const back: [Object3D, Matrix4][] = [];
  let clean = true;
  scene.traverse((o) => {
    const to = want.get(o);
    if (to) {
      back.push([o, o.matrix.clone()]);
      const local = o.parent!.matrixWorld.clone().invert().multiply(to);
      local.decompose(o.position, o.quaternion, o.scale);
      const made = new Matrix4().compose(o.position, o.quaternion, o.scale);
      // A slanted placing cannot be held by place, turn and size, so the file is left as it was.
      if (made.elements.some((v, i) => Math.abs(v - local.elements[i]!) > 1e-3 * Math.max(1, Math.abs(local.elements[i]!)))) clean = false;
    }
    o.updateMatrix();
    if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
  });
  if (clean) return true;
  for (const [o, m] of back) m.decompose(o.position, o.quaternion, o.scale);
  scene.updateMatrixWorld(true);
  return false;
}

const AXES = [[0, 1, 0], [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, -1, 0]].map((a) => new Vector3(...a));
const SIZES = [1, 0.01, 0.1, 10, 100, 0.0254, 0.001, 1000];
const UNITS: Record<number, string> = { 0.01: "centimetres", 0.0254: "inches", 0.001: "millimetres" };
const metres = (v: number) => (v >= 100 ? Math.round(v) : Number(v.toPrecision(3))).toString();

/** The scale that makes a body a likely height, when what the file says does not. */
export function likelyScale(tall: number, said = 1, animal = false): number {
  if (tall * said > 0.15 && tall * said < 12) return said;
  // Around 70 is a grown person in inches, as older game engines count, and a toddler in centimetres.
  if (tall > 55 && tall < 85 && !animal) return 0.0254;
  return SIZES.find((s) => tall * s >= 0.5 && tall * s <= 3.2) ?? 1.75 / tall;
}

/** Stands a body up on the floor in metres, facing the front, however its file had it. */
function settle(model: Group, source: RigSource, unit: number, clip: Motion | null, notes: Note[]): boolean {
  const { rig } = source;
  const body = new Humanoid(rig);
  const rest = new Pose(rig);
  const at = (part: string) => rest.getWorldPos(body.need(part));
  const scene = model.children[0]!;
  const fix = new Group();
  const both = (a: string, b = a) => at(`${a}_l`).add(at(`${b}_r`));
  const up = both("thigh").sub(both("foot")).normalize();
  const axis = AXES.reduce((a, b) => (b.dot(up) > a.dot(up) + 1e-6 ? b : a));
  if (axis.y < 0.5 && axis.dot(up) > 0.86) {
    fix.quaternion.setFromUnitVectors(axis, AXES[0]!);
    notes.push({ kind: "fixed", text: "It was lying down, so it was stood up." });
  }
  const left = at("thigh_l").sub(at("thigh_r")).applyQuaternion(fix.quaternion);
  const angle = Math.atan2(left.z, left.x);
  const quarter = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const turn = Math.abs(angle - quarter) < 0.35 ? quarter : angle;
  if (Math.abs(turn) > 0.01) {
    fix.quaternion.premultiply(new Quaternion().setFromAxisAngle(AXES[0]!, turn));
    notes.push({ kind: "fixed", text: Math.abs(turn) > 2.8 ? "It faced backward, so it was turned round." : "It faced sideways, so it was turned to the front." });
  }
  const placed = (part: string) => at(part).applyQuaternion(fix.quaternion);
  const feet = ["foot_l", "foot_r", "toe_l", "toe_r"].filter((p) => body.find(p) >= 0);
  const tall = (placed("head").y - Math.min(...feet.map((p) => placed(p).y))) * 1.14;
  const scale = tall > 1e-9 ? likelyScale(tall, unit, body.fourLegged) : 1;
  fix.scale.setScalar(scale);
  if (scale !== 1 && scale !== unit) notes.push({ kind: "fixed", text: UNITS[scale] ? `It was made in ${UNITS[scale]}. It is now ${(tall * scale).toFixed(2)} m tall.` : `It measured ${metres(tall * unit)} m, so it was sized to ${(tall * scale).toFixed(2)} m.` });

  model.remove(scene);
  fix.add(scene);
  model.add(fix);
  fix.updateMatrixWorld(true);
  const meshes = has(model, "isMesh");
  const box = meshes ? new Box3().setFromObject(model, true) : null;
  let low = box && !box.isEmpty() ? box.min.y : Math.min(...feet.map((p) => placed(p).y)) * scale - tall * scale * 0.015;
  if (box && !box.isEmpty()) {
    // Ground planes and long capes reach below the feet, but the floor is where the feet are.
    const sole = Math.min(...feet.map((p) => placed(p).y)) * scale;
    if (sole - low > tall * scale * 0.2) low = sole - tall * scale * 0.05;
  }
  const size = tall * scale;
  if (Math.abs(low) > size * 0.02) {
    // A skeleton can rest around its hips while its animation walks on the floor.
    let floor = Infinity;
    if (clip) {
      const pose = new Pose(rig);
      for (let f = 0; f < clip.frames; f += Math.max(1, Math.floor(clip.frames / 60))) {
        sampleMotion(clip, f, pose);
        for (const p of feet) floor = Math.min(floor, pose.getWorldPos(body.need(p)).applyQuaternion(fix.quaternion).y * scale);
      }
    }
    if (Math.abs(floor) < Math.min(size * 0.12, Math.abs(low) * 0.5)) {
      let top = body.need("pelvis");
      while (rig.bones[top]!.parent >= 0) top = rig.bones[top]!.parent;
      const o = source.objects[top]!;
      const world = o.getWorldPosition(new Vector3());
      world.y -= low;
      o.position.copy(o.parent!.worldToLocal(world));
    } else fix.position.y = -low;
  }
  const hips = placed("pelvis").multiplyScalar(scale);
  if (body.fourLegged) hips.add(placed("hand_l").add(placed("hand_r")).multiplyScalar(scale / 2)).multiplyScalar(0.5);
  if (Math.hypot(hips.x, hips.z) > size * 0.2) {
    fix.position.x = -hips.x;
    fix.position.z = -hips.z;
    notes.push({ kind: "fixed", text: "It stood off to one side, so it was moved to the middle." });
  }
  model.updateMatrixWorld(true);
  return true;
}

/** Swaps left and right when the feet say the names are the wrong way round. */
function rightWayRound(rig: Rig, parts: Parts, notes: Note[]): Parts {
  const body = new Humanoid(new Rig(rig.bones, parts));
  const four = body.fourLegged;
  if (!four && (body.find("toe_l") < 0 || body.find("toe_r") < 0)) return parts;
  const rest = new Pose(rig);
  const at = (p: string) => rest.getWorldPos(body.need(p));
  const up = at("thigh_l").add(at("thigh_r")).sub(at("foot_l")).sub(at("foot_r")).normalize();
  const ahead = at("thigh_l").sub(at("thigh_r")).cross(up).normalize();
  // An animal's heel can stand ahead of its paw, but its front legs are always ahead.
  const front = four ? "hand" : "toe";
  const toes = at(`${front}_l`).add(at(`${front}_r`)).sub(at("foot_l")).sub(at("foot_r"));
  toes.addScaledVector(up, -toes.dot(up));
  if (toes.length() < 1e-6 || toes.normalize().dot(ahead) > -0.6) return parts;
  notes.push({ kind: "fixed", text: "Its left and right were named the other way round." });
  return Object.fromEntries(Object.entries(parts).map(([p, b]) => [p.replace(/_([lr])$/, (_, s: string) => (s === "l" ? "_r" : "_l")), b]));
}

/** Opens a model with the files beside it, as it is. */
async function open(piece: Piece, beside: readonly Piece[]): Promise<Opened & { scene: Object3D; parts: Parts | undefined }> {
  const name = stemOf(piece.path);
  const notes: Note[] = [];
  const data = await (await piece.open()).arrayBuffer();
  const others = beside.filter((p) => p !== piece);
  const names = namesIn(data);
  for (const p of others) if (endingOf(p.path) === "mtl") for (const n of namesIn(await (await p.open()).arrayBuffer())) names.add(n);
  const pictures = await Pictures.for(piece.path, names, others);
  if (!inBrowser) pictures.manager.addHandler(/./, blank);
  try {
    let read: Raw & { used?: Piece[] };
    try {
      read = await raw(piece, data, others, pictures);
      await pictures.finish();
    } catch (cause) {
      if (cause instanceof Error && cause.name === PART_MISSING) throw cause;
      const said = cause instanceof Error && /^It (uses|keeps|was|is) /.test(cause.message) ? cause.message : "It may be damaged or saved in an unusual way.";
      throw new Error(`"${baseOf(piece.path)}" could not be read. ${said}`, { cause });
    }
    const { scene } = read;
    notes.push(...(read.notes ?? []));
    tidy(scene, notes);
    if (inBrowser) await unpackTextures(scene);
    if (mendMaterials(scene)) notes.push({ kind: "fixed", text: "Some of its surfaces were set to see-through by mistake, so they are shown." });
    const dressed = await dressByName(scene, pictures, others);
    if (dressed.length) notes.push({ kind: "fixed", text: `Pictures were matched by their names to ${words(dressed)}.` });
    else if (pictures.missing.size) notes.push({ kind: "missing", text: `It asks for ${pictures.missing.size === 1 ? "a picture that is" : `${pictures.missing.size} pictures that are`} not here: ${words([...pictures.missing])}. Bring in the whole folder or the ZIP file to see its colors.` });
    for (const p of others) if (endingOf(p.path) === "bin" && findBeside(piece.path, baseOf(p.path), others) === p && names.has(baseOf(p.path))) pictures.used.add(p);
    const model = new Group();
    model.add(scene);
    return { name, model, scene, clips: read.clips, notes, parts: read.parts, unit: read.unit ?? 1, used: [...new Set([...pictures.used, ...(read.used ?? [])])] };
  } finally {
    pictures.close();
  }
}

/** What a file shows, whether or not it has a skeleton. */
export const openModel = (piece: Piece, beside: readonly Piece[] = []): Promise<Opened> => open(piece, beside);

/** Reads a character or an animation, with everything about it put right that can be. */
export async function readModel(piece: Piece, beside: readonly Piece[] = [], options: ReadOptions = {}): Promise<ReadModel> {
  const { scene, parts: own, ...opened } = await open(piece, beside);
  const { model, clips, notes, unit } = opened;
  const file = `"${baseOf(piece.path)}"`;
  wakeBones(scene, clips, notes);
  if (!has(model, "isBone")) throw new NeedsSkeleton(`${file} has no skeleton.`, opened, null, null);

  const first = readRig(model);
  const key = skeletonKey(first.rig);
  const complete = (p: Parts | undefined): p is Parts => Boolean(p) && !new Humanoid(new Rig(first.rig.bones, p)).missing().length;
  const told = [["given", options.parts], ["file", own], ["given", await options.remembered?.(key)]].find(([, p]) => complete(p as Parts | undefined)) as ["given" | "file", Parts] | undefined;
  const matched = told ? null : matchParts(first.rig);
  const hasMesh = followsBones(model, (told?.[1] ?? matched!.parts).pelvis);
  // Some programs leave a skeleton's empty nodes in a file whose body was never fixed to them.
  if (!hasMesh && has(model, "isMesh") && !clips.length) throw new NeedsSkeleton(`${file} has bones, but its body is not fixed to them.`, opened, null, null);
  if (matched?.gaps.length) throw new NeedsSkeleton(`${file} has a skeleton, but some parts of a body could not be found in it.`, opened, first, matched);
  const how = told?.[0] ?? matched!.how;
  // What a person or the file itself says is taken as it is.
  const parts = told ? told[1] : rightWayRound(first.rig, matched!.parts, notes);

  // An animation can leave out what does not move, and then means the pose its file was in.
  const held = readRig(model, parts);
  const before = held.objects.map((o) => [o.position.clone(), o.quaternion.clone()] as const);
  if (toBindPose(scene)) notes.push({ kind: "fixed", text: "Its file held it in the middle of a pose, so it was put back in its resting pose." });
  let source = readRig(model, parts);
  const loaded = () => {
    const pose = new Pose(source.rig);
    before.forEach(([p, q], i) => {
      source.toRigPos(i, p.clone()).toArray(pose.pos, i * 3);
      source.toRigRot(i, q.clone()).toArray(pose.rot, i * 4);
    });
    return pose.update();
  };
  const real = playable(clips, source, options.empty);
  settle(model, source, unit, real[0] ? motionFromClip(real[0], source, 30, false, loaded()) : null, notes);
  source = readRig(model, parts);

  if (clips.some((c) => c.tracks.some((t) => kindOf(t) === "morphTargetInfluences" && varies(t)))) notes.push(source.face?.shaped ? { kind: "found", text: "It also holds face animation, which comes along." } : { kind: "missing", text: "It also holds shapes that change over time, under names Limber does not know. They are left out." });
  if (real.some((c) => c.tracks.some((t) => kindOf(t) === "scale" && varies(t) && source.rig.find(nodeOf(t)) >= 0))) notes.push({ kind: "missing", text: "Some of its bones stretch as it moves. The stretching is left out." });
  return {
    ...opened, source, hasMesh, how,
    motions: () => {
      const made: Motion[] = [];
      real.forEach((c, i) => {
        const motion = middle(source.rig, { ...motionFromClip(c, source, 30, false, loaded()), name: clipName(c.name, opened.name, i, real.length) });
        const twins = made.filter((m) => m.name.replace(/ \d+$/, "") === motion.name || m.name === motion.name);
        // Some files hold every animation twice, once for the skeleton's old name.
        if (twins.some((m) => alike(m, motion))) return;
        made.push({ ...motion, ...(twins.length && { name: `${motion.name} ${twins.length + 1}` }), loop: repeats(motion) });
      });
      return made;
    },
  };
}

/** The clips that move the body, from their first moment on. A file's empty takes are left out, unless there is nothing else. */
function playable(clips: readonly AnimationClip[], source: RigSource, empty = false): AnimationClip[] {
  const mine = clips.filter((c) => c.tracks.some((t) => /^(position|quaternion)$/.test(kindOf(t)) && source.rig.find(nodeOf(t)) >= 0));
  for (const c of mine) {
    // Cut from a longer timeline, one can begin at second 40. The body would stand still until then.
    const start = Math.min(...c.tracks.map((t) => t.times[0]!));
    if (start > 1e-4) { for (const t of c.tracks) t.shift(-start); c.resetDuration(); }
  }
  if (empty) return mine;
  const real = mine.filter((c) => c.duration > 0.02 || poses(c, source));
  return real.length ? real : mine.slice(0, 1);
}
/** Whether a take of a single frame holds a pose, and not only the body at rest. */
function poses(clip: AnimationClip, source: RigSource): boolean {
  const q = new Quaternion();
  return clip.tracks.some((t) => { const at = kindOf(t) === "quaternion" ? source.rig.find(nodeOf(t)) : -1; return at >= 0 && source.objects[at]!.quaternion.angleTo(q.fromArray(t.values)) > 0.05; });
}

/** Whether two takes are one, but for what is lost when a program writes them out. */
function alike(a: Motion, b: Motion): boolean {
  if (a.frames !== b.frames || a.pos.some((v, i) => Math.abs(v - b.pos[i]!) > 0.02)) return false;
  for (let i = 0; i < a.rot.length; i += 4) if (Math.abs(a.rot[i]! * b.rot[i]! + a.rot[i + 1]! * b.rot[i + 1]! + a.rot[i + 2]! * b.rot[i + 2]! + a.rot[i + 3]! * b.rot[i + 3]!) < 1 - 3e-5) return false;
  return true;
}

function clipName(own: string, file: string, n: number, of: number): string {
  const name = [...new Set(own.split("|"))].filter((w) => w && !/^(.*armature|layer\d*|base ?layer)$/i.test(w)).join(" ").trim();
  if (name && !/^(mixamo\.com|take ?\d+|animation ?\d*|default|anim|scene|unreal take|action)$/i.test(name) && of > 1) return name;
  return of > 1 ? `${file} ${n + 1}` : file;
}

/** Starts an animation in the middle of the stage, when it was recorded far off. */
function middle(rig: Rig, motion: Motion): Motion {
  const body = new Humanoid(rig);
  const hips = body.need("pelvis");
  const pose = new Pose(rig);
  const off = pose.getWorldPos(hips).sub(sampleMotion({ ...motion, loop: false }, 0, pose).getWorldPos(hips)).setY(0);
  if (off.length() < 1) return motion;
  let top = hips;
  while (rig.bones[top]!.parent >= 0) top = rig.bones[top]!.parent;
  const out = { ...motion, pos: motion.pos.slice(), rot: motion.rot.slice() };
  for (let f = 0; f < motion.frames; f++) {
    sampleMotion({ ...motion, loop: false }, f, pose);
    pose.setWorldPos(top, pose.getWorldPos(top).add(off));
    writeFrame(out, f, pose);
  }
  return out;
}

export const readModelFile = (file: Blob, fileName: string, options?: ReadOptions): Promise<ReadModel> => readModel(pieceOf(fileName, file), [], options);

/** Whether most of a body moves when its bones do. */
function followsBones(model: Object3D, hips: string | undefined): boolean {
  let [all, fixed] = [0, 0];
  model.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    const points = (o as Mesh).geometry.getAttribute("position")?.count ?? 0;
    all += points;
    let on = Boolean((o as SkinnedMesh).isSkinnedMesh && (o as SkinnedMesh).skeleton?.bones.length);
    // What hangs from above the hips only travels along, and does not bend.
    for (let up = o.parent; up && !on; up = up.parent) on = Boolean((up as Bone).isBone) && (hips === undefined || up.name === hips);
    if (on) fixed += points;
  });
  return fixed > all * 0.5;
}

export function has(model: Object3D, flag: "isSkinnedMesh" | "isMesh" | "isBone"): boolean {
  let found = false;
  model.traverse((o) => { found ||= Boolean((o as unknown as Record<string, unknown>)[flag]); });
  return found;
}
