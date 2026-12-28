import type { AnimalShape } from "../labs/animals";
import type { Marks, Moved, Place } from "../labs/joints";
import type { Stand } from "../labs/skins";
import type { Page } from "../labs/comic";
import type { Parts } from "./match";
import type { Motion } from "./motion";
import { Rig, type RigBone } from "./rig";
import type { Layer } from "./layers";
import type { Paint } from "../labs/surface";
import type { Strip } from "./strips";
import { type Table, TABLES } from "./tables";

/** The joints and the build of a four-legged animal whose skeleton was made here. */
export interface BeastKept { readonly at: Readonly<Record<string, Place>>; readonly shape: AnimalShape }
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
  readonly rigged?: { readonly name: string; readonly file: Blob; readonly beside?: readonly SavedFile[]; readonly stand: Stand; readonly marks: Marks; readonly moved?: Moved; readonly beast?: BeastKept };
}
/** What someone said about a kind of skeleton, so the same one is understood next time. `id` is its bones. */
export interface SavedSkeleton {
  readonly id: string;
  readonly savedAt: number;
  readonly parts: Parts;
}
/** A pose of the body, of one hand or of the face, with the skeleton it was made on. */
export interface SavedPose {
  readonly id: string;
  readonly savedAt: number;
  readonly name: string;
  readonly kind: "body" | "hand_l" | "hand_r" | "face";
  readonly motion: Motion;
  readonly bones: readonly RigBone[];
  readonly parts?: Parts;
  readonly picture?: Blob;
}
/** What a person noted about an animation. `id` is that of the animation, in the library or in My animations. */
export interface SavedMark { readonly id: string; readonly savedAt: number; readonly star: boolean; readonly tags: readonly string[] }
/** The colors and pictures a character was given. `id` is the character's. */
export interface SavedPaint { readonly id: string; readonly savedAt: number; readonly paint: Paint }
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
export type TableRow<T extends Table> = Tables[T];
interface Tables extends Record<Table, { readonly id: string; readonly savedAt: number }> {
  motions: SavedMotion;
  characters: SavedCharacter;
  shots: SavedShot;
  pages: Page;
  skeletons: SavedSkeleton;
  poses: SavedPose;
  marks: SavedMark;
  paints: SavedPaint;
}
export { TABLES };
/** What was on the stage a moment ago, so work goes on after a crash or the next day. */
export interface KeptStage {
  readonly at: number;
  readonly character: CharacterRef;
  readonly motion: Motion;
  readonly layers: readonly Layer[];
  readonly layer: number;
  readonly held?: unknown;
  readonly frame: number;
  /** Missing from stages stored before 0.5. */
  readonly strips?: readonly Strip[];
  readonly paint?: Paint;
}
const STAGE = "stage";

/** When a row last changed or was deleted. Other copies of the app on this computer compare these. */
export interface Change { readonly table: Table; readonly id: string; readonly at: number; readonly gone?: true }
const CHANGES = "changes";
const keyOf = (table: Table, id: string) => `${table}/${id}`;

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((ok, fail) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error ?? new Error("The browser could not reach its storage."));
  });

/** The user's work, kept in this browser. */
export class Store {
  /** Told of everything that is kept or deleted here. */
  onchange: ((change: Change) => void) | null = null;
  private constructor(private readonly db: IDBDatabase) {
    // Another tab with a newer version of the app may need the storage to itself for a moment.
    db.onversionchange = () => db.close();
  }

  static async open(): Promise<Store> {
    const request = indexedDB.open("limber", 6);
    request.onupgradeneeded = ({ oldVersion }) => {
      const { result: db, transaction } = request;
      for (const name of TABLES) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STAGE)) db.createObjectStore(STAGE);
      if (db.objectStoreNames.contains(CHANGES)) return;
      const changes = db.createObjectStore(CHANGES);
      if (!oldVersion) return;
      // What was kept before version 4 counts as changed now.
      for (const table of TABLES) {
        const keys = transaction!.objectStore(table).getAllKeys();
        keys.onsuccess = () => { for (const id of keys.result) changes.put({ table, id, at: Date.now() }, keyOf(table, String(id))); };
      }
    };
    return new Store(await done(request));
  }

  async one<K extends Table>(table: K, id: string): Promise<Tables[K] | undefined> {
    return done(this.db.transaction(table).objectStore(table).get(id) as IDBRequest<Tables[K] | undefined>);
  }
  async all<K extends Table>(table: K): Promise<Tables[K][]> {
    const rows = await done(this.db.transaction(table).objectStore(table).getAll() as IDBRequest<Tables[K][]>);
    return rows.sort((a, b) => b.savedAt - a.savedAt);
  }
  changes(): Promise<Change[]> { return done(this.db.transaction(CHANGES).objectStore(CHANGES).getAll() as IDBRequest<Change[]>); }

  /** Resolves once the browser has the row on disk, not just in memory. */
  async put<K extends Table>(table: K, row: Tables[K]): Promise<void> {
    const change = { table, id: row.id, at: Date.now() };
    await this.write(change, (rows) => rows.put(row));
    this.onchange?.(change);
  }
  async remove(table: Table, id: string): Promise<void> {
    const change = { table, id, at: Date.now(), gone: true } as const;
    await this.write(change, (rows) => rows.delete(id));
    this.onchange?.(change);
  }
  /** Keeps a row as another copy of the app has it, or lets it go as there. */
  take(change: Change, row?: unknown): Promise<void> { return this.write(change, (rows) => (change.gone ? rows.delete(change.id) : rows.put(row))); }

  stage(): Promise<KeptStage | undefined> { return done(this.db.transaction(STAGE).objectStore(STAGE).get("now") as IDBRequest<KeptStage | undefined>); }
  keepStage(stage: KeptStage): Promise<void> {
    return new Promise((ok, fail) => {
      const job = this.db.transaction(STAGE, "readwrite");
      job.oncomplete = () => ok();
      job.onabort = () => fail(job.error ?? new Error("The browser could not save this. Its storage may be full."));
      job.objectStore(STAGE).put(stage, "now");
      // Without this, the browser drops the work when the page closes before it could answer.
      job.commit();
    });
  }

  /** The sound and the video that go with the stage. */
  beside(what: "sound" | "video"): Promise<unknown> { return done(this.db.transaction(STAGE).objectStore(STAGE).get(what)); }
  keepBeside(what: "sound" | "video", kept: unknown): Promise<void> {
    return new Promise((ok, fail) => {
      const job = this.db.transaction(STAGE, "readwrite");
      job.oncomplete = () => ok();
      job.onabort = () => fail(job.error ?? new Error("The browser could not save this. Its storage may be full."));
      if (kept) job.objectStore(STAGE).put(kept, what); else job.objectStore(STAGE).delete(what);
    });
  }

  private write(change: Change, act: (rows: IDBObjectStore) => IDBRequest): Promise<void> {
    return new Promise((ok, fail) => {
      const job = this.db.transaction([change.table, CHANGES], "readwrite", { durability: "strict" });
      job.oncomplete = () => ok();
      job.onabort = () => fail(job.error ?? new Error("The browser could not save this. Its storage may be full."));
      act(job.objectStore(change.table));
      job.objectStore(CHANGES).put(change, keyOf(change.table, change.id));
    });
  }
}

export const rigOf = (saved: SavedMotion): Rig => new Rig(saved.bones, saved.parts);
