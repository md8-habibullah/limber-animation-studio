import { type Camera } from "three";
import { checkFile } from "../core/check";
import { exportFbx, exportGlb } from "../core/export";
import type { Layer } from "../core/layers";
import type { Motion } from "../core/motion";
import { packProject, unpackProject } from "../core/project";
import { inPlace } from "../core/retarget";
import { type CharacterRef, type SavedCharacter, type SavedMotion, type SavedShot, type SavedSkeleton, TABLES } from "../core/store";
import { type VideoFrameData, webmOf } from "../core/webm";
import type { Page } from "../labs/comic";
import { characterOf, refOf } from "./characters";
import { breathe } from "./dom";
import { fileName, Photographer, pngOf, zipOf } from "./photo";
import type { Hands } from "./hands";
import type { Board } from "./scene";
import type { Grip, Studio } from "./studio";
import type { Viewport } from "./viewport";

/* Writing files of what is on the stage. The buttons and the commands both use this. */

export type Format = "fbx" | "glb" | "webm" | "png";
export interface Giving {
  readonly progress?: (done: number) => void;
  readonly signal?: AbortSignal | undefined;
  /** Where a video is filmed from. The view as it is now if left out. */
  readonly camera?: ((ratio: number) => Camera) | undefined;
}
export interface Given { readonly name: string; readonly data: Blob; readonly what: string; /** What differs when the file is opened again. */ readonly wrong: readonly string[] }

/** Plays the stage through, one still picture at a time, as the view shows it. */
async function filmStage(studio: Studio, view: Viewport, set: { width: number; clear: boolean; times: number }, { camera, signal }: Giving, each: (picture: HTMLCanvasElement, n: number, of: number) => Promise<void>): Promise<void> {
  const { frame, playing } = studio;
  studio.setPlaying(false);
  studio.select(-1);
  const ratio = camera ? 16 / 9 : view.ratio;
  const height = Math.round(set.width / ratio / 2) * 2;
  const lens = new Photographer(view, set.width, height);
  const put = set.clear ? view.clearScene(true) : () => {};
  // A loop's last frame is its first again, so it is shown once.
  const once = studio.shown.loop ? studio.last : studio.last + 1;
  try {
    for (let n = 0; n < once * set.times; n++) {
      signal?.throwIfAborted();
      studio.seek(n % once);
      view.drawNow();
      await each(lens.shoot(camera?.(ratio) ?? view.shotCamera(ratio, true)), n, once * set.times);
    }
  } finally {
    put();
    lens.close();
    studio.seek(frame);
    studio.setPlaying(playing);
  }
}

async function makeVideo(studio: Studio, view: Viewport, width: number, times: number, how: Giving): Promise<Uint8Array> {
  if (!("VideoEncoder" in window)) throw new Error("This browser cannot make videos. Use a current Chrome, Brave, Edge or Firefox, or save PNG pictures instead.");
  const { fps } = studio.shown;
  const frames: VideoFrameData[] = [];
  let failed: Error | null = null;
  let encoder: VideoEncoder | null = null;
  let size = { width, height: 0 };
  await filmStage(studio, view, { width, clear: false, times }, how, async (picture, n, of) => {
    if (failed) throw failed;
    if (!encoder) {
      size = { width: picture.width, height: picture.height };
      encoder = new VideoEncoder({
        output: (chunk) => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); frames.push({ data, key: chunk.type === "key", at: chunk.timestamp / 1000 }); },
        error: (e) => { failed = e; },
      });
      encoder.configure({ codec: "vp8", ...size, bitrate: Math.round(size.width * size.height * fps * 0.18), framerate: fps });
    }
    const still = new VideoFrame(picture, { timestamp: Math.round((n * 1e6) / fps), duration: Math.round(1e6 / fps) });
    encoder.encode(still, { keyFrame: n % (fps * 2) === 0 });
    still.close();
    how.progress?.((n + 1) / of);
    // Waits for the encoder when it falls behind, and lets the page breathe.
    do await breathe(); while (encoder.encodeQueueSize > 8);
  });
  await (encoder as VideoEncoder | null)?.flush();
  if (failed) throw failed;
  return webmOf(frames, { ...size, codec: "V_VP8", milliseconds: (frames.length * 1000) / fps });
}

/** Engines tell animations in one file apart by name. */
export function apart(motions: readonly Motion[]): Motion[] {
  const seen = new Map<string, number>();
  return motions.map((m) => {
    const n = (seen.get(m.name) ?? 0) + 1;
    seen.set(m.name, n);
    return n > 1 ? { ...m, name: `${m.name} ${n}` } : m;
  });
}

/** An FBX or GLB with these animations. It is opened again and compared before it is handed over. */
export async function modelFile(studio: Studio, format: "fbx" | "glb", name: string, motions: readonly Motion[], { mesh = true, still = false } = {}): Promise<Given> {
  const { model, source } = studio.character;
  const all = apart(still ? motions.map((m) => inPlace(studio.rig, m)) : motions);
  const bytes = await (format === "fbx" ? exportFbx : exportGlb)(model, source, all, { mesh });
  const data = new Blob([bytes as BlobPart], { type: format === "glb" ? "model/gltf-binary" : "application/octet-stream" });
  const file = `${fileName(name)}.${format}`;
  return { name: file, data, what: all.length > 1 ? `${all.length} animations` : `"${all[0]!.name}"`, wrong: await checkFile(data, file, studio.rig, all, mesh ? { model, source } : undefined) };
}

/** A video, or a picture of every frame in a ZIP. */
export async function filmFile(studio: Studio, view: Viewport, format: "webm" | "png", set: { width: number; times: number }, how: Giving = {}): Promise<Given> {
  const name = fileName(studio.shown.name);
  const what = `"${studio.shown.name}"`;
  if (format === "webm") return { name: `${name}.webm`, what, wrong: [], data: new Blob([(await makeVideo(studio, view, set.width, set.times, how)) as BlobPart], { type: "video/webm" }) };
  const files: Record<string, Blob> = {};
  await filmStage(studio, view, { width: set.width, clear: true, times: 1 }, how, async (picture, n, of) => {
    files[`${name}_${String(n).padStart(4, "0")}.png`] = await pngOf(picture);
    how.progress?.((n + 1) / of);
  });
  return { name: `${name}_pictures.zip`, what: `${Object.keys(files).length} pictures of ${what}`, data: await zipOf(files), wrong: [] };
}

interface Project {
  stage: { character: CharacterRef; motion: Motion; layers: readonly Layer[]; layer: number };
  motions: SavedMotion[];
  characters: SavedCharacter[];
  shots: SavedShot[];
  pages: Page[];
  /** Missing from projects made before 0.2. */
  skeletons?: SavedSkeleton[];
}

interface Stage { character: CharacterRef; motion: Motion; layers: readonly Layer[]; layer: number; held: Grip }
/** The stage as it is now, for going on with it somewhere else. */
export const stageFile = async ({ character, motion, layers, layer, held }: Studio): Promise<Blob> =>
  new Blob([(await packProject({ character: refOf(character), motion, layers, layer, held } satisfies Stage)) as BlobPart]);
export async function openStage(studio: Studio, hands: Hands, data: Uint8Array, by: string | null): Promise<void> {
  const s = unpackProject(data) as Stage;
  const character = await characterOf(studio.store, s.character);
  // Things that were brought in to hold are not kept, so those hands are empty.
  const known = (["l", "r"] as const).every((side) => !s.held[side] || hands.kinds.some(([id]) => id === s.held[side]!.kind));
  studio.together(`Open ${s.motion.name}`, by, () => {
    studio.wear(character, s.motion);
    studio.setLayers("Open layers", s.layers, s.layer);
    if (known) studio.setHeld("Hold", s.held);
  });
}

/** Everything in this browser as one project file. */
export async function projectFile(studio: Studio): Promise<Blob> {
  const { store } = studio;
  const [motions, characters, shots, pages, skeletons] = await Promise.all([store.all("motions"), store.all("characters"), store.all("shots"), store.all("pages"), store.all("skeletons")]);
  const project: Project = { stage: { character: refOf(studio.character), motion: studio.motion, layers: studio.layers, layer: studio.layer }, motions, characters, shots, pages, skeletons };
  return new Blob([(await packProject(project)) as BlobPart], { type: "application/zip" });
}

/** Puts everything a project file holds into this browser and its stage on the stage. */
export async function openProject(studio: Studio, board: Board, file: Blob): Promise<void> {
  const { store } = studio;
  const p = unpackProject(new Uint8Array(await file.arrayBuffer())) as Project;
  for (const table of TABLES) for (const row of p[table] ?? []) await store.put(table, row as never);
  await studio.loadSaved();
  await board.load();
  studio.emit("cast", "pages");
  studio.setPreview(null);
  const character = await characterOf(store, p.stage.character);
  studio.together("Open project", null, () => {
    studio.wear(character, p.stage.motion);
    studio.setLayers("Open project", p.stage.layers, p.stage.layer);
  });
}

