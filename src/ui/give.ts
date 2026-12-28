import { type Camera } from "three";
import { checkFile } from "../core/check";
import { bvhOf } from "../core/bvh";
import { exportFbx, exportGlb } from "../core/export";
import type { Layer } from "../core/layers";
import type { Motion } from "../core/motion";
import { type Film, mp4Of } from "../core/mp4";
import { type NameStyle, namesFor } from "../core/names";
import { packProject, unpackProject } from "../core/project";
import { inPlace, travelOf } from "../core/retarget";
import { type Change, type CharacterRef, type Store, TABLES, type TableRow } from "../core/store";
import type { Table } from "../core/tables";
import type { Strip } from "../core/strips";
import type { Paint } from "../labs/surface";
import { vrmaOf } from "../core/vrma";
import { type VideoFrameData, webmOf } from "../core/webm";
import { fileFrom, fileName, godotName, isBare, isPicture, type ModelFormat, type PictureFormat, readmeOf, type SheetItem, sheetOf, type Target, type TargetId, TARGETS } from "../labs/targets";
import { characterOf, refOf } from "./characters";
import { breathe, few } from "./dom";
import { Photographer, pngOf, zipOf } from "./photo";
import type { Hands } from "./hands";
import type { KeptMedia, Media } from "./media";
import { encodeSound, soundFor } from "./sound";
import type { Board } from "./scene";
import type { Character, Grip, Studio } from "./studio";
import type { Viewport } from "./viewport";

/* Writing files of what is on the stage. The buttons and the commands both use this. */

export interface Giving {
  readonly progress?: (done: number) => void;
  readonly signal?: AbortSignal | undefined;
  /** The first and last frame of a video. All of them if left out. */
  readonly part?: readonly [number, number] | undefined;
  /** Where a video is filmed from. The view as it is now if left out. */
  readonly camera?: ((ratio: number) => Camera) | undefined;
  /** The sound of the timeline goes into a video, unless it is switched off. */
  readonly media?: Media | undefined;
}
export interface Given { readonly name: string; readonly data: Blob; readonly what: string; /** What differs when the file is opened again. */ readonly wrong: readonly string[] }

/** Plays the stage through, one still picture at a time, as the view shows it. */
async function filmStage(studio: Studio, view: Viewport, set: { width: number; clear: boolean; times: number }, { camera, signal, part }: Giving, each: (picture: HTMLCanvasElement, n: number, of: number) => Promise<void>): Promise<void> {
  const { frame, playing } = studio;
  studio.setPlaying(false);
  studio.select(-1);
  const ratio = camera ? 16 / 9 : view.ratio;
  const height = Math.round(set.width / ratio / 2) * 2;
  const lens = new Photographer(view, set.width, height);
  const put = set.clear ? view.clearScene(true) : () => {};
  const from = part?.[0] ?? 0;
  const to = part?.[1] ?? studio.last;
  // A loop's last frame is its first again, so it is shown once.
  const once = to - from + (studio.shown.loop && to === studio.last && !from ? 0 : 1);
  try {
    for (let n = 0; n < once * set.times; n++) {
      signal?.throwIfAborted();
      studio.seek(from + (n % once));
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

/** H.264 in the smallest kind that this size and speed fit in, since old players refuse larger ones. */
async function mp4Setup(width: number, height: number, fps: number): Promise<VideoEncoderConfig> {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level = ([[3600, 108_000, "1f"], [8192, 245_760, "28"], [8704, 522_240, "2a"], [22_080, 589_824, "32"], [36_864, 983_040, "33"]] as const).find(([size, speed]) => blocks <= size && blocks * fps <= speed)?.[2] ?? "34";
  for (const kind of ["6400", "4d00", "4200", "42e0"]) {
    const set: VideoEncoderConfig = { codec: `avc1.${kind}${level}`, width, height, bitrate: Math.round(width * height * fps * 0.16), framerate: fps, avc: { format: "avc" } };
    if ((await VideoEncoder.isConfigSupported(set).catch(() => null))?.supported) return set;
  }
  throw new Error("This browser cannot make MP4 videos. Use a current Chrome, Edge or Brave, or choose WebM.");
}
const COLORS: Record<string, number> = { bt709: 1, smpte170m: 6, bt470bg: 5, "iec61966-2-1": 13, rgb: 0 };
const colorOf = (c?: VideoColorSpaceInit): Film["color"] => (c?.primaries && c.transfer && c.matrix ? [COLORS[c.primaries] ?? 2, COLORS[c.transfer] ?? 2, COLORS[c.matrix] ?? 2, Boolean(c.fullRange)] : undefined);

async function makeVideo(studio: Studio, view: Viewport, format: "mp4" | "webm", set: { width: number; times: number }, how: Giving): Promise<Uint8Array> {
  if (!("VideoEncoder" in window)) throw new Error("This browser cannot make videos. Use a current Chrome, Brave, Edge or Firefox, or save PNG pictures instead.");
  const { fps } = studio.shown;
  const frames: VideoFrameData[] = [];
  let failed: Error | null = null;
  let encoder: VideoEncoder | null = null;
  let size = { width: set.width, height: 0 };
  let setup: Uint8Array | null = null;
  let color: Film["color"];
  await filmStage(studio, view, { ...set, width: Math.round(set.width / 2) * 2, clear: false }, how, async (picture, n, of) => {
    if (failed) throw failed;
    if (!encoder) {
      size = { width: picture.width, height: picture.height };
      encoder = new VideoEncoder({
        output: (chunk, about) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          frames.push({ data, key: chunk.type === "key", at: chunk.timestamp / 1000 });
          const given = about?.decoderConfig;
          if (given?.description && !setup) setup = new Uint8Array(ArrayBuffer.isView(given.description) ? given.description.buffer.slice(given.description.byteOffset, given.description.byteOffset + given.description.byteLength) : given.description.slice(0));
          color ??= colorOf(given?.colorSpace);
        },
        error: (e) => { failed = e; },
      });
      encoder.configure(format === "mp4" ? await mp4Setup(size.width, size.height, fps) : { codec: "vp8", ...size, bitrate: Math.round(size.width * size.height * fps * 0.18), framerate: fps });
    }
    const still = new VideoFrame(picture, { timestamp: Math.round((n * 1e6) / fps), duration: Math.round(1e6 / fps) });
    encoder.encode(still, { keyFrame: n % (fps * 2) === 0 });
    still.close();
    how.progress?.((n + 1) / of);
    // Waits for the encoder when it falls behind, and lets the page breathe.
    do await breathe(); while (encoder.encodeQueueSize > 8);
  });
  await (encoder as VideoEncoder | null)?.flush();
  (encoder as VideoEncoder | null)?.close();
  if (failed) throw failed;
  const { media, part } = how;
  const sound = media?.sound && media.samples && !media.muted ? await encodeSound(await soundFor(media.sound, media.samples, part?.[0] ?? 0, frames.length / set.times, fps, set.times), format) : null;
  if (media?.sound && !media.muted && !sound) studio.say("This browser cannot put sound into a video, so it has none.", true);
  if (format === "webm") return webmOf(frames, { ...size, codec: "V_VP8", milliseconds: (frames.length * 1000) / fps }, sound);
  if (!setup) throw new Error("This browser made a video that cannot be put into an MP4. Choose WebM.");
  return mp4Of(frames, { ...size, fps, setup, color }, sound);
}

/** Engines tell animations in one file apart by name. */
export function apart(motions: readonly Motion[]): Motion[] {
  const seen = new Set<string>();
  return motions.map((m) => {
    let { name } = m;
    // Godot repeats what ends in "-loop", so the number goes before that.
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = m.name.replace(/(-loop)?$/, ` ${n}$1`);
    seen.add(name.toLowerCase());
    return name === m.name ? m : { ...m, name };
  });
}

export interface PackSet {
  readonly target: TargetId;
  readonly format: ModelFormat;
  /** Whose names the bones take. */
  readonly names: NameStyle;
  readonly mesh: boolean;
  /** Takes the travel out. */
  readonly still: boolean;
  /** A file for each animation. */
  readonly each: boolean;
  /** Puts in what the program needs to set everything by itself, and says how. */
  readonly helper: boolean;
  /** The files' names, such as `{character}@{name}`. The target's own if left out. */
  readonly pattern?: string | undefined;
}
/** The settings that fit a program best with the character on the stage. */
export function setFor(studio: Studio, target: TargetId): PackSet {
  const t: Target = TARGETS[target];
  const format = t.formats.find((f): f is ModelFormat => !isPicture(f)) ?? "fbx";
  return { target, format, names: studio.character.own || isBare(format) ? t.names : "own", mesh: !isBare(format), still: false, each: t.each, helper: Boolean(t.helper) };
}

/** Files that belong together, by their path in the folder they go into. */
export interface Pack { readonly name: string; readonly files: Readonly<Record<string, Uint8Array>>; readonly what: string; readonly wrong: readonly string[] }
/** One file, or a ZIP where there are more. */
export async function packed({ name, files, what, wrong }: Pack): Promise<Given> {
  const [[path, data], ...rest] = Object.entries(files) as [[string, Uint8Array], ...[string, Uint8Array][]];
  if (!rest.length) return { name: path, data: new Blob([data as BlobPart], { type: path.endsWith(".glb") ? "model/gltf-binary" : "application/octet-stream" }), what, wrong };
  return { name: `${name}.zip`, data: await zipOf(files), what, wrong };
}

/** Animations as files for another program. Each is opened again and compared before it is handed over. */
export async function modelFiles(studio: Studio, title: string, motions: readonly Motion[], set: PackSet, how: Giving = {}): Promise<Pack> {
  const { character, rig } = studio;
  const { model, source } = character;
  const target: Target = TARGETS[set.target];
  const names = namesFor(rig, set.names);
  const mesh = set.mesh && !isBare(set.format);
  const all = apart(motions.map((m) => (set.still ? inPlace(rig, m) : m)).map((m) => (set.target === "godot" ? { ...m, name: godotName(m) } : m)));
  const each = all.length > 1 && (set.each || isBare(set.format));
  // The body goes into a file of its own once, and not into every animation again.
  const groups: { clips: Motion[]; mesh: boolean }[] = each ? [...(mesh ? [{ clips: [], mesh }] : []), ...all.map((m) => ({ clips: [m], mesh: false }))] : [{ clips: all, mesh }];
  const files: Record<string, Uint8Array> = {};
  const items: SheetItem[] = [];
  const wrong: string[] = [];
  for (const [n, group] of groups.entries()) {
    how.signal?.throwIfAborted();
    how.progress?.(n / groups.length);
    await breathe();
    const [first] = group.clips;
    const pattern = set.pattern ?? (each && first ? target.pattern : "{name}");
    const own = !first ? character.name : group.clips.length > 1 || all.length === 1 ? title : first.name;
    const base = fileFrom(first ? pattern : "{name}", { name: own, character: fileName(character.name), n: String(items.filter((i) => i.clips.length).length + 1).padStart(2, "0"), fps: all[0]!.fps, for: set.target });
    let file = `${base}.${set.format}`;
    for (let k = 2; files[file]; k++) file = `${base}_${k}.${set.format}`;
    let data: Uint8Array;
    let called: readonly (string | null)[] = names;
    if (set.format === "bvh" || set.format === "vrma") ({ data, names: called } = set.format === "bvh" ? bvhOf(rig, first!, names) : vrmaOf(rig, group.clips));
    else data = await (set.format === "fbx" ? exportFbx : exportGlb)(model, source, group.clips, { mesh: group.mesh, names });
    const off = await checkFile(new Blob([data as BlobPart]), file, rig, group.clips, group.mesh ? { model, source } : undefined, called);
    wrong.push(...(groups.length > 1 ? off.map((w) => `${file}: ${w}`) : off));
    files[file] = data;
    items.push({ file, character: group.mesh, clips: group.clips });
  }
  const what = `${all.length > 1 ? `${all.length} animations` : `"${motions[0]!.name}"`}${set.target === "other" ? "" : ` for ${target.label}`}`;
  const name = `${fileName(title)}_for_${set.target}`;
  if (items.length === 1 && !set.helper) return { name, files, what, wrong };
  const { body } = studio;
  const root = names[body.find("root")] ?? null;
  const { helper } = target;
  const text = new TextEncoder();
  return {
    name, what, wrong,
    files: {
      ...files, "Read me first.txt": text.encode(readmeOf(set.target, items)),
      ...(set.helper && helper && { [helper.path]: text.encode(helper.text), "limber.json": text.encode(sheetOf(set.target, character.name, !body.fourLegged && !body.missing().length, root, (m) => travelOf(rig, m) < 0.05, items)) }),
    },
  };
}

/** A video, or a picture of every frame in a ZIP. */
export async function filmFile(studio: Studio, view: Viewport, format: PictureFormat, set: { width: number; times: number }, how: Giving = {}): Promise<Given> {
  const name = fileName(studio.shown.name);
  const what = `"${studio.shown.name}"`;
  if (format !== "png") return { name: `${name}.${format}`, what, wrong: [], data: new Blob([(await makeVideo(studio, view, format, set, how)) as BlobPart], { type: `video/${format}` }) };
  const files: Record<string, Blob> = {};
  await filmStage(studio, view, { width: set.width, clear: true, times: 1 }, how, async (picture, n, of) => {
    files[`${name}_${String(n).padStart(4, "0")}.png`] = await pngOf(picture);
    how.progress?.((n + 1) / of);
  });
  return { name: `${name}_pictures.zip`, what: `${Object.keys(files).length} pictures of ${what}`, data: await zipOf(files), wrong: [] };
}

/** What is on the stage, in a file. The lists that are missing in files of earlier versions begin empty. */
interface Stage { character: CharacterRef; motion: Motion; layers: readonly Layer[]; layer: number; held?: Grip; strips?: readonly Strip[]; paint?: Paint }
interface Project extends Partial<{ [T in Table]: readonly TableRow<T>[] }> { stage: Stage; sound?: KeptMedia | null; video?: KeptMedia | null; /** When each thing last changed. Missing from files of 0.4.0 and before. */ changes?: readonly Change[] }

export const stageOf = ({ now: { character, motion, layers, layer, held, strips, paint } }: Studio): Stage => ({ character: refOf(character), motion, layers, layer, held: { ...held, before: null }, strips, paint });
/** Puts a stage back as it was. Things that were brought in to hold are not kept, so those hands are empty. */
export function putStage(studio: Studio, hands: Hands, character: Character, s: Stage): void {
  studio.wear(character, s.motion);
  studio.setLayers("Open layers", s.layers, s.layer);
  if (s.strips?.length) studio.keepStrips(s.strips);
  if (s.paint) studio.setPaint("Open colors", s.paint);
  if (s.held && (["l", "r"] as const).every((side) => !s.held![side] || hands.kinds.some(([id]) => id === s.held![side]!.kind))) studio.setHeld("Hold", s.held);
}
/** The stage as it is now, for going on with it somewhere else. */
export const stageFile = async (studio: Studio): Promise<Blob> => new Blob([(await packProject(stageOf(studio))) as BlobPart]);
export async function openStage(studio: Studio, hands: Hands, data: Uint8Array, by: string | null): Promise<void> {
  const s = unpackProject(data) as Stage;
  const character = await characterOf(studio.store, s.character);
  studio.together(`Open ${s.motion.name}`, by, () => putStage(studio, hands, character, s));
}

/** Everything in Limber as one project file. */
export async function projectFile(studio: Studio, media: Media): Promise<Blob> {
  const rows = await Promise.all(TABLES.map(async (t) => [t, await studio.store.all(t)] as const));
  const project = { stage: stageOf(studio), ...Object.fromEntries(rows), sound: media.sound, video: media.video, changes: await studio.store.changes() } as Project;
  return new Blob([(await packProject(project)) as BlobPart], { type: "application/zip" });
}

/** Puts the things of a project file beside those in Limber. What changed here since the file was saved stays as it is, and its names are given back. */
export async function bringRows(store: Pick<Store, "one" | "put" | "changes">, p: Partial<{ [T in Table]: readonly TableRow<T>[] }> & { changes?: readonly Change[] }): Promise<string[]> {
  const times = (all: readonly Change[]) => new Map(all.filter((c) => !c.gone).map((c) => [`${c.table}/${c.id}`, c.at]));
  const [here, there] = [times(await store.changes()), times(p.changes ?? [])];
  const kept: string[] = [];
  for (const table of TABLES) for (const row of p[table] ?? []) {
    const key = `${table}/${row.id}`;
    // What was deleted here comes back: that is what one opens an old file for.
    const mine = here.has(key) ? await store.one(table, row.id) : undefined;
    const [now, then] = p.changes ? [here.get(key) ?? 0, there.get(key) ?? 0] : [mine?.savedAt ?? 0, row.savedAt];
    if (mine && now >= then) { if (now > then) kept.push(nameOfRow(mine)); continue; }
    await store.put(table, row as never);
  }
  return kept;
}
const nameOfRow = (row: object): string => { const { name, title, motion } = row as { name?: string; title?: string; motion?: Motion }; return motion?.name ?? name ?? title ?? "a shot"; };

/** Puts everything a project file holds into Limber and its stage on the stage. Gives back what the person has to know about it. */
export async function openProject(studio: Studio, board: Board, hands: Hands, media: Media, file: Blob): Promise<string> {
  const { store } = studio;
  const p = unpackProject(new Uint8Array(await file.arrayBuffer())) as Project;
  const kept = await bringRows(store, p);
  await studio.loadSaved();
  await board.load();
  studio.emit("cast", "pages", "poses", "marks");
  studio.setPreview(null);
  const character = await characterOf(store, p.stage.character);
  studio.together("Open project", null, () => putStage(studio, hands, character, p.stage));
  if ("sound" in p) await media.setSound(p.sound ?? null);
  if ("video" in p) await media.setVideo(p.video ?? null);
  return kept.length ? `You changed ${few([...new Set(kept)].map((n) => `"${n}"`))} after this file was saved, so ${kept.length === 1 ? "that stays as it is" : "those stay as they are"} now.` : "";
}
