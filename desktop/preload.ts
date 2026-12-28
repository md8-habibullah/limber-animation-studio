import { contextBridge, ipcRenderer, webUtils } from "electron";
import { type About, type Answer, type AskName, CHANNEL, type Desktop, type Opened } from "./said";

/* The small door between the page and the desktop app. The page gets these functions and nothing else. */

const about = JSON.parse(decodeURIComponent(process.argv.find((a) => a.startsWith("--limber-about="))!.slice(15))) as About;
const tell = async (name: AskName | "known", set: unknown): Promise<unknown> => {
  const said = await ipcRenderer.invoke(CHANNEL + name, set) as Answer<unknown>;
  if ("error" in said) throw new Error(said.error);
  return said.ok;
};
const desktop: Desktop = {
  about,
  // The page must not say by itself which paths are known: those would then be open for writing.
  ask: (async (name, set) => { if ((name as string) === "known") throw new Error("No."); return tell(name, set); }) as Desktop["ask"],
  // This path comes from the file a person chose. A page cannot make one up.
  placeOf: async (file) => { const place = webUtils.getPathForFile(file); return place ? await tell("known", { place }) as string : null; },
  onopen: (fn) => { ipcRenderer.on(`${CHANNEL}open`, (_, file: Opened) => fn(file)); },
  onclose: (fn) => { ipcRenderer.on(`${CHANNEL}close`, () => fn()); },
  onfetch: (fn) => { ipcRenderer.on(`${CHANNEL}fetch`, (_, done: number) => fn(done)); },
};
contextBridge.exposeInMainWorld("limberDesktop", desktop);
