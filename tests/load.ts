import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Library, type LibraryIndex } from "../src/core/library";
import type { Motion } from "../src/core/motion";
import { type RigSource, readRig } from "../src/core/rig";
import { withoutImages } from "../tools/glb";

const read = (path: string) => readFileSync(new URL(`../public/library/${path}`, import.meta.url));

export async function loadCharacter(name = "mannequin") {
  const file = withoutImages(read(`characters/${name}.glb`));
  return (await new GLTFLoader().parseAsync(file.buffer as ArrayBuffer, "")).scene;
}

export function loadLibrary(): Library {
  const data = read("library.bin");
  return new Library(JSON.parse(read("library.json").toString()) as LibraryIndex, new DataView(data.buffer, data.byteOffset, data.byteLength));
}

export async function loadIdle(): Promise<{ source: RigSource; idle: Motion }> {
  return { source: readRig(await loadCharacter()), idle: loadLibrary().read("Idle_Loop") };
}
