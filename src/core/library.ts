import { type Motion, restMotion } from "./motion";
import { Rig, type RigBone } from "./rig";

export interface LibraryClip {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly pack: string;
  readonly frames: number;
  readonly fps: number;
  readonly loop: boolean;
  /** How far it travels over the floor, in metres. */
  readonly travels: number;
  /** Where its data starts in the library's data file, in bytes. */
  readonly at: number;
  /** Bones that move from their rest place as well as turning. */
  readonly moving: readonly number[];
}

export interface LibraryIndex {
  readonly bones: readonly RigBone[];
  readonly clips: readonly LibraryClip[];
}

const TURN = 32767;
const round4 = (n: number) => Math.ceil(n / 4) * 4;
const turnBytes = (frames: number, bones: number) => round4(frames * bones * 8);

/** Turns are kept as 16-bit numbers (within 0.004 degrees) and places as 32-bit. */
export function packMotion(motion: Motion, rig: Rig): { data: Uint8Array; moving: number[] } {
  const { bones, frames } = motion;
  const moving = rig.bones.flatMap((b, i) => {
    for (let f = 0; f < frames; f++)
      for (let k = 0; k < 3; k++) if (Math.abs(motion.pos[(f * bones + i) * 3 + k]! - b.restPos[k]!) > 1e-5) return [i];
    return [];
  });
  const turns = turnBytes(frames, bones);
  const data = new Uint8Array(turns + moving.length * frames * 12);
  const view = new DataView(data.buffer);
  motion.rot.forEach((v, i) => view.setInt16(i * 2, Math.round(Math.min(Math.max(v, -1), 1) * TURN), true));
  moving.forEach((bone, m) => {
    for (let f = 0; f < frames; f++)
      for (let k = 0; k < 3; k++) view.setFloat32(turns + ((m * frames + f) * 3 + k) * 4, motion.pos[(f * bones + bone) * 3 + k]!, true);
  });
  return { data, moving };
}

export class Library {
  readonly rig: Rig;
  private readonly byId: ReadonlyMap<string, LibraryClip>;

  constructor(readonly index: LibraryIndex, private readonly data: DataView) {
    this.rig = new Rig(index.bones);
    this.byId = new Map(index.clips.map((c) => [c.id, c]));
  }

  static async load(base: string): Promise<Library> {
    const get = async (name: string) => {
      const reply = await fetch(`${base}${name}`);
      if (!reply.ok) throw new Error(`The animation library could not be read (${name}: ${reply.status}).`);
      return reply;
    };
    const [index, data] = await Promise.all([get("library.json"), get("library.bin")]);
    return new Library((await index.json()) as LibraryIndex, new DataView(await data.arrayBuffer()));
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  /** Reads an animation out, on the library's own skeleton. */
  read(id: string): Motion {
    const clip = this.byId.get(id);
    if (!clip) throw new Error(`The library has no animation called "${id}".`);
    const { frames, moving, at } = clip;
    const bones = this.rig.size;
    const motion = { ...restMotion(this.rig, clip.name, frames, clip.fps), loop: clip.loop };
    for (let q = 0; q < frames * bones; q++) {
      let length = 0;
      for (let k = 0; k < 4; k++) length += (motion.rot[q * 4 + k] = this.data.getInt16(at + (q * 4 + k) * 2, true) / TURN) ** 2;
      length = Math.sqrt(length);
      for (let k = 0; k < 4; k++) motion.rot[q * 4 + k]! /= length;
    }
    const places = at + turnBytes(frames, bones);
    moving.forEach((bone, m) => {
      for (let f = 0; f < frames; f++)
        for (let k = 0; k < 3; k++) motion.pos[(f * bones + bone) * 3 + k] = this.data.getFloat32(places + ((m * frames + f) * 3 + k) * 4, true);
    });
    return motion;
  }
}
