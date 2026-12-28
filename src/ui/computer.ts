import type { Desktop } from "../../desktop/said";
import { h } from "./dom";

/* What the computer itself can do for the page. A browser can do a little of it, the desktop app all. */

/** The desktop app around this page, or null in a browser. */
export const desktop: Desktop | null = (window as { limberDesktop?: Desktop }).limberDesktop ?? null;

/** A file on the computer that can be written again and again. */
export interface Place { readonly name: string; write(data: Blob): Promise<void>; readonly show?: () => void }

interface Handle { readonly name: string; createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>; getFile(): Promise<File> }
interface FolderHandle { readonly name: string; getDirectoryHandle(name: string, set: { create: boolean }): Promise<FolderHandle>; getFileHandle(name: string, set: { create: boolean }): Promise<Handle> }
interface Pickers {
  showSaveFilePicker?(set: { suggestedName: string; id: string; types: { description: string; accept: Record<string, string[]> }[] }): Promise<Handle>;
  showDirectoryPicker?(set: { id: string; mode: "readwrite" }): Promise<FolderHandle>;
}
const pickers = window as Pickers;
/** Null when the person closed the box, and every other problem as it is. */
const orNull = <T>(asked: Promise<T>): Promise<T | null> => asked.catch((e: unknown) => { if (e instanceof DOMException && e.name === "AbortError") return null; throw e; });

export const placeAt = (path: string): Place => ({
  name: path.replace(/^.*[\\/]/, ""),
  write: async (data) => { await desktop!.ask("write", { place: path, data: new Uint8Array(await data.arrayBuffer()) }); },
  show: () => void desktop!.ask("show", { place: path }),
});

const places = new WeakMap<Blob, string>();
/** A file that was opened from outside, which remembers where it lies. */
export function fileAt(name: string, data: Uint8Array, place: string): File {
  const file = new File([data as BlobPart], name);
  places.set(file, place);
  return file;
}
/** Where a file lies on the computer, or null in a browser, which does not say. */
export const placeOf = async (file: Blob): Promise<string | null> => places.get(file) ?? (desktop && file instanceof File ? await desktop.placeOf(file).catch(() => null) : null);

/** Whether a file can be written again without asking. Otherwise every save is a new download. */
export const canKeepPlace = Boolean(desktop ?? pickers.showSaveFilePicker);
/** Asks where a file goes. Null when the person changes their mind. */
export async function askPlace(name: string, about: string): Promise<Place | null> {
  if (desktop) { const path = await desktop.ask("place", { name, about }); return path === null ? null : placeAt(path); }
  const ending = /\.\w+$/.exec(name)?.[0] ?? "";
  const handle = await orNull(pickers.showSaveFilePicker!({ suggestedName: name, id: "limber-project", types: [{ description: about, accept: { "application/octet-stream": [ending] } }] }));
  return handle && { name: handle.name, write: async (data) => { const file = await handle.createWritable(); await file.write(data); await file.close(); } };
}

const KINDS: Record<string, string> = { limber: "Limber project", fbx: "FBX model", glb: "glTF model", bvh: "BVH animation", vrma: "VRM animation", mp4: "Video", webm: "Video", zip: "ZIP", pdf: "PDF", mcpb: "Claude extension" };
/** How many files went out since the start, so the guide knows when the last step is done. */
export const exported = { files: 0 };
/** Hands a file to the person: the browser puts it with the downloads, and the desktop app asks where it goes. Gives back its name, or null. */
export async function saveFile(data: Blob, name: string): Promise<string | null> {
  if (desktop) {
    const place = await askPlace(name, KINDS[/\.(\w+)$/.exec(name)?.[1] ?? ""] ?? "File");
    if (!place) return null;
    await place.write(data);
    exported.files++;
    return place.name;
  }
  const url = URL.createObjectURL(data);
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  exported.files++;
  return name;
}

export const canUseFolder = Boolean(pickers.showDirectoryPicker);
/** Asks for a folder, and gives back what writes files that belong together into one of their own there. A name that is taken gets a number. */
export async function askFolder(id: string): Promise<((name: string, files: Readonly<Record<string, Uint8Array>>) => Promise<string>) | null> {
  const into = await orNull(pickers.showDirectoryPicker!({ id: `limber-${id}`, mode: "readwrite" }));
  return into && (async (name, files) => {
    let free = name;
    for (let n = 2; await into.getDirectoryHandle(free, { create: false }).then(() => true, () => false); n++) free = `${name} ${n}`;
    const own = await into.getDirectoryHandle(free, { create: true });
    for (const [path, data] of Object.entries(files)) {
      const steps = path.split("/");
      let at = own;
      for (const step of steps.slice(0, -1)) at = await at.getDirectoryHandle(step, { create: true });
      const file = await (await at.getFileHandle(steps.at(-1)!, { create: true })).createWritable();
      await file.write(new Blob([data as BlobPart]));
      await file.close();
    }
    exported.files++;
    return `${into.name}/${free}`;
  });
}
