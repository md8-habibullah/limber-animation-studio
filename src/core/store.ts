import type { AnimalShape } from "../labs/animals";
import type { Marks, Moved } from "../labs/joints";
import type { Stand } from "../labs/skins";
import type { Page } from "../labs/comic";
import type { Parts } from "./match";
import type { Motion } from "./motion";
import { Rig, type RigBone } from "./rig";

/** An animation of the user's own, with the skeleton it was made on. */
export interface SavedMotion {
  readonly id: string;
  readonly savedAt: number;
  readonly motion: Motion;
  readonly bones: readonly RigBone[];
  /** Which bone is which part of the body, when the names alone do not say. */
  readonly parts?: Parts;
}
/** A file as it was brought in, by its name or its path in the folder or ZIP it came in. */
export interface SavedFile { readonly path: string; readonly file: Blob }
export interface SavedCharacter {
  readonly id: string;
  readonly savedAt: number;
  readonly name: string;
  readonly file: Blob;
  /** The file's own name and folder, when they differ from `name`. */
  readonly path?: string;
  /** Pictures and data the file points to. */
  readonly beside?: readonly SavedFile[];
  /** Which bone is which part of the body, when a person said so. */
  readonly parts?: Parts;
  readonly picture?: Blob;
  /** Pieces that are put away, such as the other weapons of a pack's knight. */
  readonly hidden?: readonly string[];
  /** Set while it has no skeleton to move by: what is missing, for showing. */
  readonly waiting?: string;
  /** Set when its skeleton was made here: the files it came from and where the joints were put. */
  readonly rigged?: { readonly name: string; readonly file: Blob; readonly beside?: readonly SavedFile[]; readonly stand: Stand; readonly marks: Marks; readonly moved?: Moved };
}
/** What someone said about a kind of skeleton, so the same one is understood next time. `id` is its bones. */
export interface SavedSkeleton {
  readonly id: string;
  readonly savedAt: number;
  readonly parts: Parts;
}
/** Enough to find or rebuild a character later. */
export interface CharacterRef {
  readonly id: string;
  readonly name: string;
  /** Set for an animal that was built here. */
  readonly shape?: AnimalShape;
}
export interface SavedFigure {
  readonly name: string;
  /** Someone in a pose, or one of the set pieces. */
  readonly who: { readonly character: CharacterRef; readonly motion: Motion; readonly held: readonly HeldRef[] } | null;
  readonly piece: string | null;
  readonly color: string | null;
  readonly place: readonly [number, number, number];
  readonly yaw: number;
  readonly size: number;
}
export interface HeldRef {
  readonly prop: string;
  readonly side: "l" | "r";
  readonly offset: { readonly move: readonly [number, number, number]; readonly turn: readonly [number, number, number] };
}
/** A picture on the storyboard, with the scene it was taken of. */
export interface SavedShot {
  readonly id: string;
  readonly savedAt: number;
  readonly order: number;
  readonly note: string;
  readonly width: number;
  readonly height: number;
  readonly picture: Blob;
  readonly camera: { readonly position: readonly [number, number, number]; readonly target: readonly [number, number, number]; readonly lens: number; readonly roll: number };
  readonly actor: SavedFigure;
  readonly figures: readonly SavedFigure[];
}
interface Tables {
  motions: SavedMotion;
  characters: SavedCharacter;
  shots: SavedShot;
  pages: Page;
  skeletons: SavedSkeleton;
}
export const TABLES = ["motions", "characters", "shots", "pages", "skeletons"] as const satisfies readonly (keyof Tables)[];

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((ok, fail) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error ?? new Error("The browser could not reach its storage."));
  });

/** The user's work, kept in this browser. */
export class Store {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(): Promise<Store> {
    const request = indexedDB.open("limber", 3);
    request.onupgradeneeded = () => {
      for (const name of TABLES) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: "id" });
    };
    return new Store(await done(request));
  }

  async one<K extends keyof Tables>(table: K, id: string): Promise<Tables[K] | undefined> {
    return done(this.db.transaction(table).objectStore(table).get(id) as IDBRequest<Tables[K] | undefined>);
  }
  async all<K extends keyof Tables>(table: K): Promise<Tables[K][]> {
    const rows = await done(this.db.transaction(table).objectStore(table).getAll() as IDBRequest<Tables[K][]>);
    return rows.sort((a, b) => b.savedAt - a.savedAt);
  }

  /** Resolves once the browser has the row on disk, not just in memory. */
  put<K extends keyof Tables>(table: K, row: Tables[K]): Promise<void> {
    return this.write(table, (rows) => rows.put(row));
  }
  remove(table: keyof Tables, id: string): Promise<void> {
    return this.write(table, (rows) => rows.delete(id));
  }

  private write(table: keyof Tables, act: (rows: IDBObjectStore) => IDBRequest): Promise<void> {
    return new Promise((ok, fail) => {
      const job = this.db.transaction(table, "readwrite", { durability: "strict" });
      job.oncomplete = () => ok();
      job.onabort = () => fail(job.error ?? new Error("The browser could not save this. Its storage may be full."));
      act(job.objectStore(table));
    });
  }
}

export const rigOf = (saved: SavedMotion): Rig => new Rig(saved.bones, saved.parts);
