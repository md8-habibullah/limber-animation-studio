/* What the desktop app and its page say to each other. Both sides read this file. */

/** What starts the program for AI apps, as their settings want it. */
export interface Start { readonly command: string; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> }
/** What the page is told when it is loaded. */
export interface About {
  readonly version: string;
  readonly system: string;
  /** The key of this page for the program for AI apps. */
  readonly key: string;
  readonly start: Start;
}
/** A file that was opened from outside, such as by a double-click. */
export interface Opened { readonly name: string; readonly data: Uint8Array; /** Where it is, for saving to it again. */ readonly place: string }
export interface Newer { readonly version: string; readonly size: number; readonly notes: string; /** Where its file is. */ readonly from: string; /** Limber installs it by itself. Otherwise the person does. */ readonly itself: boolean }

/** What the page can ask for. Every answer is what was asked for, or an error in plain words. */
export interface Asks {
  /** Asks the person where to save. Gives back the place, or null. */
  place(set: { name: string; about: string }): string | null;
  write(set: { place: string; data: Uint8Array }): void;
  show(set: { place: string }): void;
  /** A .blend file as GLB, by its place or by what is in it. */
  blend(set: { place: string } | { data: Uint8Array }): Uint8Array;
  /** The page is up, and says which files were opened before. */
  ready(set: null): readonly Opened[];
  /** Everything is stored, so the window can close. */
  stored(set: null): void;
  newer(set: null): Newer | null;
  /** Fetches the new version, starts its installer and closes the app. Only on Windows. */
  update(set: null): void;
  /** Folders AI apps may use. Asks the person for another one if `add` is set. */
  folders(set: { add: boolean }): readonly string[];
}
export type AskName = keyof Asks;
export type Answer<T> = { readonly ok: T } | { readonly error: string };
export const CHANNEL = "limber:";

/** What the page finds as `window.limberDesktop`. */
export interface Desktop {
  readonly about: About;
  ask<N extends AskName>(name: N, set: Parameters<Asks[N]>[0]): Promise<ReturnType<Asks[N]>>;
  /** Where a file lies that a person chose or dropped, or null. */
  placeOf(file: File): Promise<string | null>;
  onopen(fn: (file: Opened) => void): void;
  /** The window is about to close. */
  onclose(fn: () => void): void;
  /** How much of the new version has arrived, from 0 to 1. */
  onfetch(fn: (done: number) => void): void;
}
