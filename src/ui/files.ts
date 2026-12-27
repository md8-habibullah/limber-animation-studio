import { zipSync } from "fflate";
import { exportFbx, exportGlb } from "../core/export";
import type { Layer } from "../core/layers";
import type { Motion } from "../core/motion";
import { packProject, unpackProject } from "../core/project";
import { inPlace } from "../core/retarget";
import { type CharacterRef, type SavedCharacter, type SavedMotion, type SavedShot, type SavedSkeleton, TABLES } from "../core/store";
import { type VideoFrameData, webmOf } from "../core/webm";
import type { Page } from "../labs/comic";
import { characterOf, refOf } from "./characters";
import { check, filesButton, h, percent, pick, slider } from "./dom";
import { fileName, Photographer, pngOf, saveFile } from "./photo";
import type { Board } from "./story";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

type Format = "fbx" | "glb" | "webm" | "png";

/** Plays the stage through, one still picture at a time, as the view shows it. */
async function filmStage(studio: Studio, view: Viewport, set: { width: number; clear: boolean; times: number }, each: (picture: HTMLCanvasElement, n: number, of: number) => Promise<void>): Promise<void> {
  const { frame, playing } = studio;
  studio.setPlaying(false);
  studio.select(-1);
  const ratio = view.ratio;
  const height = Math.round(set.width / ratio / 2) * 2;
  const lens = new Photographer(view, set.width, height);
  const put = set.clear ? view.clearScene(true) : () => {};
  // A loop's last frame is its first again, so it is shown once.
  const once = studio.shown.loop ? studio.last : studio.last + 1;
  try {
    for (let n = 0; n < once * set.times; n++) {
      studio.seek(n % once);
      view.drawNow();
      await each(lens.shoot(view.shotCamera(ratio, true)), n, once * set.times);
    }
  } finally {
    put();
    lens.close();
    studio.seek(frame);
    studio.setPlaying(playing);
  }
}

async function makeVideo(studio: Studio, view: Viewport, width: number, times: number, progress: (done: number) => void): Promise<Uint8Array> {
  if (!("VideoEncoder" in window)) throw new Error("This browser cannot make videos. Use a current Chrome, Brave, Edge or Firefox, or save PNG pictures instead.");
  const { fps } = studio.shown;
  const frames: VideoFrameData[] = [];
  let failed: Error | null = null;
  let encoder: VideoEncoder | null = null;
  let size = { width, height: 0 };
  await filmStage(studio, view, { width, clear: false, times }, async (picture, n, of) => {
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
    progress((n + 1) / of);
    // Waits for the encoder when it falls behind, and lets the page breathe.
    do await new Promise((ok) => setTimeout(ok)); while (encoder.encodeQueueSize > 8);
  });
  await (encoder as VideoEncoder | null)?.flush();
  if (failed) throw failed;
  return webmOf(frames, { ...size, codec: "V_VP8", milliseconds: (frames.length * 1000) / fps });
}

export function exportButton(studio: Studio, view: Viewport): HTMLElement {
  const set = { format: "fbx" as Format, what: "stage", mesh: true, still: false, width: 1280, times: 1 };
  const box = h("div", { class: "popover", id: "export-box" });
  box.popover = "auto";
  const go = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
    go.disabled = true;
    try {
      const name = await save();
      box.hidePopover();
      studio.say(`Exported ${name}.`);
    } finally {
      go.disabled = false;
      go.textContent = "Export file";
    }
  }) }, "Export file");
  const progress = (done: number) => { go.textContent = `Drawing, ${percent(done)}`; };

  const chosen = (): { name: string; motions: Motion[] } => {
    if (set.what === "stage") { const m = studio.baked(); return { name: m.name, motions: [m] }; }
    const clips = studio.library.index.clips.filter((c) => c.category === set.what);
    const motions = set.what === "mine" ? studio.saved.map((s) => studio.savedMotion(s)) : clips.map((c) => studio.libraryMotion(c.id));
    if (!motions.length) throw new Error("There is nothing in My animations yet.");
    // Engines tell animations in one file apart by name.
    const seen = new Map<string, number>();
    return { name: set.what === "mine" ? "My animations" : set.what, motions: motions.map((m) => {
      const n = (seen.get(m.name) ?? 0) + 1;
      seen.set(m.name, n);
      return n > 1 ? { ...m, name: `${m.name} ${n}` } : m;
    }) };
  };
  const save = async (): Promise<string> => {
    if (set.format === "webm") {
      const file = `${fileName(studio.shown.name)}.webm`;
      saveFile(new Blob([(await makeVideo(studio, view, set.width, set.times, progress)) as BlobPart], { type: "video/webm" }), file);
      return file;
    }
    if (set.format === "png") {
      const files: Record<string, [Uint8Array, { level: 0 }]> = {};
      const name = fileName(studio.shown.name);
      await filmStage(studio, view, { width: set.width, clear: true, times: 1 }, async (picture, n, of) => {
        files[`${name}_${String(n).padStart(4, "0")}.png`] = [new Uint8Array(await (await pngOf(picture)).arrayBuffer()), { level: 0 }];
        progress((n + 1) / of);
      });
      saveFile(new Blob([zipSync(files) as BlobPart]), `${name}_pictures.zip`);
      return `${name}_pictures.zip`;
    }
    const { name, motions } = chosen();
    const { model, source } = studio.character;
    const bytes = await (set.format === "fbx" ? exportFbx : exportGlb)(model, source, set.still ? motions.map((m) => inPlace(studio.rig, m)) : motions, { mesh: set.mesh });
    const file = `${fileName(name)}.${set.format}`;
    saveFile(new Blob([bytes as BlobPart]), file);
    return motions.length > 1 ? `${motions.length} animations in ${file}` : file;
  };
  const more = h("div", { class: "tool-part" });
  const show = () => {
    const picture = set.format === "webm" || set.format === "png";
    more.replaceChildren(...(picture ? [
      pick("Width", [["640", "640 pixels"], ["1280", "1280 pixels"], ["1920", "1920 pixels"], ["2560", "2560 pixels"]], String(set.width), (v) => { set.width = Number(v); }),
      ...(set.format === "webm" ? [slider({ label: "Plays", min: 1, max: 10, step: 1, value: set.times, show: (v) => (v === 1 ? "once" : `${v} times`), onmove: (v) => { set.times = v; } })] : []),
      h("p", { class: "hint" }, set.format === "webm" ? "Filmed from where the view is now." : "One picture a frame, with a clear background."),
    ] : [
      pick("What", [["stage", "The animation on the stage"], ["mine", `All of My animations (${studio.saved.length})`],
        ...(studio.body.fourLegged ? [] : [...new Set(studio.library.index.clips.map((c) => c.category))].map((c) => [c, `Library: ${c}`] as const))], set.what, (v) => { set.what = v; }),
      check("Include the character", set.mesh, (on) => { set.mesh = on; }, "Off: the skeleton and animation alone"),
      check("Keep it on the spot", set.still, (on) => { set.still = on; }, "Takes the travel out"),
    ]));
  };
  box.append(h("h2", {}, "Export"),
    pick("Format", [["fbx", "FBX, for Unreal, Unity, Blender and Maya"], ["glb", "GLB, for Godot, Blender and the web"], ["webm", "WebM video"], ["png", "PNG pictures"]], set.format, (v) => { set.format = v; show(); }), more, go);
  box.addEventListener("beforetoggle", show);
  show();
  const button = h("button", { class: "primary" }, "Export");
  button.popoverTargetElement = box;
  return h("div", { class: "holder" }, button, box);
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

/** Puts everything a project file holds into this browser and its stage on the stage. */
export async function openProject(studio: Studio, board: Board, file: Blob): Promise<void> {
  const { store } = studio;
  const p = unpackProject(new Uint8Array(await file.arrayBuffer())) as Project;
  for (const table of TABLES) for (const row of p[table] ?? []) await store.put(table, row as never);
  await studio.loadSaved();
  await board.load();
  studio.emit("cast", "pages");
  studio.setPreview(null);
  studio.wear(await characterOf(store, p.stage.character), p.stage.motion);
  studio.setLayers("Open project", p.stage.layers, p.stage.layer);
}

export function projectButton(studio: Studio, board: Board): HTMLElement {
  const box = h("div", { class: "popover", id: "project-box" });
  box.popover = "auto";
  const { store } = studio;
  box.append(h("h2", {}, "Project file"),
    h("p", { class: "hint" }, "Everything you made in this browser: the stage with its layers, My animations, imported characters, shots and comic pages. Keep a copy, or carry it to another computer."),
    h("div", { class: "buttons" },
      h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
        const [motions, characters, shots, pages, skeletons] = await Promise.all([store.all("motions"), store.all("characters"), store.all("shots"), store.all("pages"), store.all("skeletons")]);
        const project: Project = { stage: { character: refOf(studio.character), motion: studio.motion, layers: studio.layers, layer: studio.layer }, motions, characters, shots, pages, skeletons };
        saveFile(new Blob([(await packProject(project)) as BlobPart]), "project.limber");
        box.hidePopover();
        studio.say("Saved project.limber.");
      }) }, "Save project file"),
      filesButton("Open project file", ([file]) => void studio.attempt(async () => {
        await openProject(studio, board, file!);
        box.hidePopover();
        studio.say(`Opened ${file!.name}. What was already in this browser is still here too.`);
      }), { accept: ".limber" })));
  const button = h("button", {}, "Project");
  button.popoverTargetElement = box;
  return h("div", { class: "holder" }, button, box);
}
