import { type ReadModel, readModelFile } from "../core/import";
import type { CharacterRef, Store } from "../core/store";
import { readRig } from "../core/rig";
import { buildAnimal } from "../labs/animals";
import type { Character } from "./studio";

export const LIBRARY = `${import.meta.env.BASE_URL}library/`;

export const characterFrom = (id: string, read: ReadModel): Character => ({ id, name: read.name, model: read.model, source: read.source });

export async function builtIn(id: "mannequin" | "mannequin-f", name: string): Promise<Character> {
  const reply = await fetch(`${LIBRARY}characters/${id}.glb`);
  if (!reply.ok) throw new Error(`The character "${name}" could not be loaded (${reply.status}).`);
  return { ...characterFrom(id, await readModelFile(await reply.blob(), `${id}.glb`)), name };
}

export async function characters(store: Store): Promise<{ id: string; name: string; load: () => Promise<Character> }[]> {
  return [
    { id: "mannequin", name: "Mannequin", load: () => builtIn("mannequin", "Mannequin") },
    { id: "mannequin-f", name: "Female mannequin", load: () => builtIn("mannequin-f", "Female mannequin") },
    ...(await store.all("characters")).map((c) => ({
      id: c.id, name: c.name, load: async () => characterFrom(c.id, await readModelFile(c.file, c.name)),
    })),
  ];
}

/** Finds a character again, or builds the animal it was. */
export async function characterOf(store: Store, ref: CharacterRef): Promise<Character> {
  if (ref.shape) {
    const model = buildAnimal(ref.shape);
    return { id: ref.id, name: ref.name, model, source: readRig(model), shape: ref.shape };
  }
  const found = (await characters(store)).find((c) => c.id === ref.id);
  if (!found) throw new Error(`"${ref.name}" is no longer among the characters in this browser.`);
  return found.load();
}
export const refOf = (c: Character): CharacterRef => ({ id: c.id, name: c.name, ...(c.shape && { shape: c.shape }) });
