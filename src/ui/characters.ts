import { type Material, type Mesh, MeshStandardMaterial, type Object3D } from "three";
import { type Piece, pieceOf, stemOf } from "../core/bundle";
import { has, type ReadModel, readModel, readModelFile } from "../core/import";
import type { CharacterRef, SavedCharacter, SavedFile, Store } from "../core/store";
import { readRig } from "../core/rig";
import { buildAnimal } from "../labs/animals";
import { giveFace } from "../labs/mask";
import type { BodyPiece, Character } from "./studio";

/** A character with the colors and pictures it was given here. */
export async function painted(store: Store, c: Character): Promise<Character> {
  const kept = await store.one("paints", c.id);
  return kept ? { ...c, paint: kept.paint } : c;
}

export const LIBRARY = `${import.meta.env.BASE_URL}library/`;

export const characterFrom = (id: string, read: ReadModel): Character => ({ id, name: read.name, model: read.model, source: read.source });

export async function builtIn(id: (typeof BUILT_IN)[number][0], name: string): Promise<Character> {
  const withFace = id === "mannequin-face";
  const reply = await fetch(`${LIBRARY}characters/${withFace ? "mannequin" : id}.glb`);
  if (!reply.ok) throw new Error(`The character "${name}" could not be loaded (${reply.status}).`);
  const read = await readModelFile(await reply.blob(), `${id}.glb`);
  read.model.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const was = (mesh.material as Material).name;
    mesh.material = new MeshStandardMaterial({ name: was, color: was === "M_Joints" ? "#5d8fae" : "#d9ddd9", roughness: 0.72 });
  });
  if (!withFace) return { ...characterFrom(id, read), name, own: true };
  giveFace(read.model);
  return { id, name, model: read.model, source: readRig(read.model, read.source.rig.parts), own: true };
}

export const fileOf = async (piece: Piece): Promise<SavedFile> => ({ path: piece.path, file: await piece.open() });
export const piecesOf = (files: readonly SavedFile[] = []) => files.map((f) => pieceOf(f.path, f.file));
/** Characters from before 0.2 are named by their file. */
export const shownName = (c: SavedCharacter): string => (c.path ? c.name : stemOf(c.name));
export async function loadCharacter(c: SavedCharacter): Promise<Character> {
  return dressed(c, await readModel(pieceOf(c.path ?? c.name, c.file), piecesOf(c.beside), { parts: c.parts }));
}
/** A saved character from its file, without the pieces that were put away. */
export function dressed(c: SavedCharacter, read: ReadModel): Character {
  const pieces = bodyPieces(read.model);
  for (const p of pieces) if (c.hidden?.includes(p.name)) p.mesh.removeFromParent();
  return { ...characterFrom(c.id, read), name: shownName(c), pieces, ...(c.rigged && { own: true }) };
}
function bodyPieces(model: Object3D): BodyPiece[] {
  const out: BodyPiece[] = [];
  const seen = new Map<string, number>();
  model.traverse((o) => {
    if (!(o as Mesh).isMesh || has(o, "isBone")) return;
    const plain = o.name.replace(/_mesh$/, "").replaceAll("_", " ").trim() || "Piece";
    const n = (seen.get(plain) ?? 0) + 1;
    seen.set(plain, n);
    out.push({ name: n > 1 ? `${plain} ${n}` : plain, mesh: o, parent: o.parent! });
  });
  return out;
}

export const BUILT_IN = [["mannequin", "Mannequin"], ["mannequin-f", "Female mannequin"], ["mannequin-face", "Mannequin with a face"]] as const;

/** Every character that can go on the stage. Those still without a skeleton are left out. */
export async function characters(store: Store): Promise<{ id: string; name: string; load: () => Promise<Character> }[]> {
  return [
    ...BUILT_IN.map(([id, name]) => ({ id, name, load: async () => painted(store, await builtIn(id, name)) })),
    ...(await store.all("characters")).filter((c) => !c.waiting).map((c) => ({ id: c.id, name: shownName(c), load: async () => painted(store, await loadCharacter(c)) })),
  ];
}

/** Finds a character again, or builds the animal it was. */
export async function characterOf(store: Store, ref: CharacterRef): Promise<Character> {
  if (ref.shape) {
    const model = buildAnimal(ref.shape);
    return painted(store, { id: ref.id, name: ref.name, model, source: readRig(model), shape: ref.shape });
  }
  const found = (await characters(store)).find((c) => c.id === ref.id);
  if (!found) throw new Error(`"${ref.name}" is no longer among the characters in this browser.`);
  return found.load();
}
export const refOf = (c: Character): CharacterRef => ({ id: c.id, name: c.name, ...(c.shape && { shape: c.shape }) });
