import { type Object3D, Vector3 } from "three";
import type { Piece } from "../core/bundle";
import { exportGlb } from "../core/export";
import { readRig } from "../core/rig";
import type { SavedCharacter } from "../core/store";
import { giveSkeleton } from "../labs/autorig";
import { jointsFrom, lookAt, type Look, type Mark, MARKS, type Marks, type Moved, type Place, withOldMarks } from "../labs/joints";
import { type Skin, skinsOf, solidOf, type Stand, surfaceOf } from "../labs/skins";
import type { Solid } from "../labs/solid";
import { bodyIn, findStand } from "../labs/stand";
import { fileOf, shownName } from "./characters";
import { breathe } from "./dom";
import { portraitOf } from "./portrait";
import type { Studio } from "./studio";

export interface Unrigged {
  readonly name: string;
  readonly piece: Piece;
  readonly beside: readonly Piece[];
  readonly model: Object3D;
  readonly why: string;
}
export const otherSide = (id: string) => id.replace(/_([lr])$/, (_, s: string) => (s === "l" ? "_r" : "_l"));
/** Marks where two answers fitted almost as well. */
export const DOUBT = 0.03;

/** A finished model as it is kept, with what it was made from. */
export async function keepRigged(model: Object3D, original: Unrigged, stand: Stand, marks: Marks, moved: Moved, before?: SavedCharacter): Promise<SavedCharacter> {
  const picture = await portraitOf(model);
  const name = before ? shownName(before) : original.name;
  return {
    id: before?.id ?? crypto.randomUUID(), savedAt: before?.savedAt ?? Date.now(), name, path: `${name}.glb`, ...(picture && { picture }),
    file: new Blob([(await exportGlb(model, readRig(model), [], { mesh: true })) as BlobPart]),
    rigged: { name: original.piece.path, file: await original.piece.open(), beside: await Promise.all(original.beside.map(fileOf)), stand, marks, moved },
  };
}

export interface RigPlan {
  /** Marks put elsewhere. The others stay where they were, or where they are found. */
  readonly joints?: Readonly<Partial<Record<Mark, readonly number[]>>>;
  /** Moves the same mark on the other side as well. */
  readonly both?: boolean;
  readonly turns?: number;
  readonly height?: number;
}
export interface RiggedAlone {
  readonly character: SavedCharacter;
  /** Off when it does not look much like a body with two arms and two legs. */
  readonly sure: boolean;
  readonly doubts: readonly Mark[];
  readonly marks: Marks;
  readonly fingers: number;
}

/** Gives a model a skeleton without asking anyone, and says how sure it is. */
export async function rigAlone(studio: Studio, original: Unrigged, plan: RigPlan = {}, before?: SavedCharacter, progress: (done: number, text: string) => void = () => {}): Promise<RiggedAlone> {
  const was = before?.rigged;
  const asked = plan.joints ?? {};
  let stand: Stand;
  progress(0, "Finding the body");
  await breathe();
  if (was) stand = was.stand;
  else { const { cost: _, ...found } = await findStand(original.model, breathe); stand = found; }
  if (plan.turns) stand = { ...stand, round: (stand.round + plan.turns) % 4 };
  const by = plan.height ? plan.height / stand.height : 1;
  stand = { ...stand, height: stand.height * by };

  let skins: readonly Skin[];
  let solid: Solid;
  let look: Look | null = null;
  // Joints given for a body that has some already change those. Without any, all are looked for again.
  const old = was && !plan.turns && (Object.keys(asked).length || plan.height) ? was.marks : null;
  if (old) { skins = skinsOf(original.model, stand); solid = solidOf(skins, stand.height); }
  else ({ stand, skins, solid, look } = await bodyIn(original.model, stand, breathe));
  progress(0.2, "Placing the joints");
  await breathe();
  const grown = <T extends Readonly<Record<string, Place>>>(all: T) => Object.fromEntries(Object.entries(all).map(([k, p]) => [k, p.map((n) => n * by)])) as unknown as T;
  const complete = old && MARKS.every((m) => old[m]?.length === 3);
  let marks: Marks = old ? (complete ? grown(old) : withOldMarks(old, lookAt(solid).marks, solid)) : look!.marks;
  const moved: Moved = old ? grown(was!.moved ?? {}) : {};
  for (const [name, at] of Object.entries(asked) as [Mark, readonly number[]][]) {
    const from = new Vector3(...marks[name]);
    const to = new Vector3(...(at as Place));
    const twin = otherSide(name) as Mark;
    marks = { ...marks, [name]: to.toArray() as Place };
    if (plan.both === false || twin === name || asked[twin]) continue;
    const [x, y, z] = marks[twin];
    marks = { ...marks, [twin]: [x - (to.x - from.x), y + to.y - from.y, z + to.z - from.z] };
  }
  const skin = surfaceOf(skins);
  const joints = jointsFrom(solid, skin, marks, moved);
  const model = await giveSkeleton(skins, skin, solid, joints, studio.library.rig, async (done) => { progress(0.2 + done * 0.7, "Binding the skin"); await breathe(); });
  progress(0.95, "Keeping it");
  return {
    character: await keepRigged(model, original, stand, marks, moved, before), sure: look?.sure ?? true, marks,
    doubts: MARKS.filter((m) => (look?.doubt[m] ?? 0) > DOUBT && !asked[m]), fingers: joints.fingers.l.length + joints.fingers.r.length,
  };
}
