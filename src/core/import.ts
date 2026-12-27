import { type AnimationClip, Box3, Group, LoadingManager, type Object3D } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { Humanoid } from "./humanoid";
import { Pose } from "./pose";
import { type RigSource, readRig } from "./rig";

export interface ReadModel {
  readonly name: string;
  readonly model: Object3D;
  readonly source: RigSource;
  readonly clips: readonly AnimationClip[];
  readonly hasMesh: boolean;
}

/** A model that can be shown but not moved, because it has no skeleton we know. */
export class NeedsSkeleton extends Error {
  constructor(message: string, readonly model: Object3D) {
    super(message);
  }
}

const WHITE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mP4DwABAQEAHLCMmQAAAABJRU5ErkJggg==";
/** For every loader. A model can name pictures kept elsewhere; they are left white, so opening one never contacts another computer. */
export const inFileOnly = new LoadingManager().setURLModifier((url) => (/^(blob|data):/i.test(url) ? url : WHITE));

async function open(file: Blob, fileName: string): Promise<{ scene: Object3D; model: Group; clips: AnimationClip[] }> {
  const kind = /\.(glb|fbx|obj)$/i.exec(fileName)?.[1]?.toLowerCase();
  if (!kind) throw new Error(`"${fileName}" is not a GLB, FBX or OBJ file.`);
  const data = await file.arrayBuffer();
  let scene: Object3D;
  let clips: AnimationClip[] = [];
  try {
    if (kind === "glb") {
      const gltf = await new GLTFLoader(inFileOnly).parseAsync(data, "");
      [scene, clips] = [gltf.scene, gltf.animations];
    } else if (kind === "obj") {
      scene = new OBJLoader().parse(new TextDecoder().decode(data));
    } else {
      scene = new FBXLoader(inFileOnly).parse(data, "");
      clips = scene.animations;
    }
  } catch (cause) {
    throw new Error(`"${fileName}" could not be read. It may be damaged or saved in an unusual way.`, { cause });
  }
  const model = new Group();
  model.add(scene);
  return { scene, model, clips };
}

/** What a file shows, whether or not it has a skeleton. */
export const modelIn = async (file: Blob, fileName: string): Promise<Object3D> => (await open(file, fileName)).model;

/** Reads a character or an animation from a file. Files in centimetres are brought to metres. */
export async function readModelFile(file: Blob, fileName: string): Promise<ReadModel> {
  const { scene, model, clips } = await open(file, fileName);
  if (!has(model, "isBone")) throw new NeedsSkeleton(`"${fileName}" has no skeleton. Use Import character to give it one.`, model);
  let source = readRig(model);
  const body = new Humanoid(source.rig);
  const gaps = body.missing();
  if (gaps.length) throw new NeedsSkeleton(`"${fileName}" has a skeleton, but these parts could not be found in it: ${gaps.join(", ")}.`, model);
  const hips = new Pose(source.rig).getWorldPos(body.need("pelvis")).y;
  if (hips > 10) {
    scene.scale.multiplyScalar(0.01);
    source = readRig(model);
  }
  return {
    name: fileName.replace(/\.[^.]+$/, ""), model, source, clips,
    hasMesh: !new Box3().setFromObject(model).isEmpty() && has(model, "isSkinnedMesh"),
  };
}

export function has(model: Object3D, flag: "isSkinnedMesh" | "isMesh" | "isBone"): boolean {
  let found = false;
  model.traverse((o) => { found ||= Boolean((o as unknown as Record<string, unknown>)[flag]); });
  return found;
}
