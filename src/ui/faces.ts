import { Vector3 } from "three";
import { faceRow } from "../core/between";
import { FACE, shapeAt } from "../core/face";
import type { Layer } from "../core/layers";
import { Pose } from "../core/pose";
import { blinking, type Expression, EXPRESSIONS, expressionOf, FACE_GROUPS, following, lookWay, speaking } from "../labs/faces";
import { characters } from "./characters";
import { askName, askToDelete, h, percent, pick, slider } from "./dom";
import type { Media } from "./media";
import { showMenu } from "./menu";
import { savePose, usePose } from "./poses";
import type { Studio } from "./studio";
import { plainShape } from "./timeline";
import type { Viewport } from "./viewport";

export const NO_FACE = "This character has no face shapes and no joints for jaw or eyes, so its face cannot move.";
const canMove = (studio: Studio) => { const { face } = studio.character.source; if (!face) throw new Error(NO_FACE); return face; };

/** Keys a whole face on a frame, so that nothing of the one before is left in it. */
export function keyFace(studio: Studio, face: ArrayLike<number>, label: string, frame = Math.round(studio.frame)): void {
  const { has } = canMove(studio);
  const pose = studio.poseAt(frame, new Pose(studio.rig));
  const layer = studio.layers[studio.layer]!;
  const only = new Set<number>();
  for (const i of has) if (face[i]! > 1e-4 || pose.face[i]! > 1e-4 || layer.face.has(i)) only.add(faceRow(i));
  pose.face.set(Array.from({ length: FACE.length }, (_, i) => (has.has(i) ? face[i]! : 0)));
  if (!only.size) { studio.say("The face rests on this frame already."); return; }
  if (frame !== Math.round(studio.frame)) studio.seek(frame);
  studio.keyPose(label, pose, only);
}
/** Puts a layer over the others. One of the same name makes room for it. */
function putLayer(studio: Studio, layer: Layer): void {
  canMove(studio);
  studio.setLayers(`Add ${layer.name.toLowerCase()}`, [...studio.layers.filter((l) => l.name !== layer.name), layer], Math.min(studio.layer, studio.layers.filter((l) => l.name !== layer.name).length));
}
export const blinkBySelf = (studio: Studio, every: number): void => putLayer(studio, blinking(studio.motion.frames, studio.motion.fps, every));

export type LookAt = "ahead" | "camera" | "hand_l" | "hand_r" | readonly [number, number, number];
/** Lets the eyes follow something through the whole animation. */
export function followWith(studio: Studio, at: LookAt, camera: Vector3 | null = null): void {
  if (at === "ahead") {
    const layers = studio.layers.filter((l) => l.name !== "Eyes");
    if (layers.length !== studio.layers.length && layers.length) studio.setLayers("Eyes look ahead", layers, Math.min(studio.layer, layers.length - 1));
    return;
  }
  const { body, rig, motion: { frames } } = studio;
  const pose = new Pose(rig);
  const place = Array.isArray(at) ? new Vector3(...(at as [number, number, number])) : null;
  const point = (_: number, p: Pose) => (place ?? (at === "camera" ? camera! : p.getWorldPos(body.need(at as string)))).clone();
  putLayer(studio, following(body, (f) => studio.poseAt(f, pose), new Pose(rig), frames, point));
}
/** Moves the lips with the sound on the timeline. */
export function speakWith(studio: Studio, media: Media, strength = 1): void {
  canMove(studio);
  const { sound, samples } = media;
  if (!sound || !samples) throw new Error("There is no sound on the timeline yet. Right-click the timeline and choose Add a sound.");
  const one = samples.getChannelData(0);
  const all = samples.numberOfChannels > 1 ? one.map((v, i) => (v + samples.getChannelData(1)[i]!) / 2) : one;
  putLayer(studio, speaking(all, samples.sampleRate, sound.at, studio.motion.frames, studio.motion.fps, strength));
}

export function facePanel(studio: Studio, view: Viewport, media: Media): HTMLElement {
  let strength = 1;
  const box = h("div", { class: "tool-part" });
  const now = () => studio.poseAt(Math.round(studio.frame), new Pose(studio.rig)).face;
  /** Shows a face while a slider or the pad is dragged. */
  const live = (change: (face: Float32Array) => void) => {
    if (studio.playing || studio.preview) return;
    const frame = Math.round(studio.frame);
    const pose = studio.poseAt(frame, new Pose(studio.rig));
    change(pose.face);
    view.live = { pose, frame };
    view.redraw();
  };
  const keep = (label: string, shapes: readonly number[]) => void studio.attempt(() => {
    const { live: shown } = view;
    view.live = null;
    view.redraw();
    if (shown) studio.keyPose(label, shown.pose, new Set(shapes.map(faceRow)));
  });

  const sliders = new Map<number, HTMLElement & { value: number }>();
  const saved = h("ul", { class: "tiles faces" });
  let urls: string[] = [];
  const showSaved = () => void studio.attempt(async () => {
    const all = (await studio.store.all("poses")).filter((p) => p.kind === "face");
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    saved.replaceChildren(...all.map((p) => {
      const use = () => void studio.attempt(() => usePose(studio, p));
      const url = p.picture ? URL.createObjectURL(p.picture) : "";
      if (url) urls.push(url);
      return h("li", {}, h("button", { class: "tile", title: "Puts it on this frame. Right-click for more", onclick: use, oncontextmenu: (e: MouseEvent) => {
        e.preventDefault();
        showMenu(e, [{ name: "Use", run: use }, { name: "Delete", run: () => void studio.attempt(async () => { if (await askToDelete(`Delete "${p.name}"?`, "The face is deleted for good. Animations made with it stay.")) { await studio.store.remove("poses", p.id); studio.emit("poses"); } }) }]);
      } }, h("span", { class: "face" }, url ? h("img", { src: url, alt: "" }) : null), h("span", { class: "tile-name" }, p.name)));
    }));
  });

  /** A small field in which the eyes are led by hand. */
  const pad = () => {
    const eyes = h("button", { class: "eye-pad", title: "Drag to turn the eyes", "aria-label": "Where the eyes look. Arrow keys move them" }, h("i", {}));
    const shapes = FACE.flatMap((n, i) => (n.startsWith("eyeLook") ? [i] : []));
    const to = (x: number, y: number) => {
      eyes.style.setProperty("--x", String(x));
      eyes.style.setProperty("--y", String(y));
      const way = lookWay(new Vector3(Math.tan(x * 0.5), Math.tan(-y * 0.4), 1));
      live((face) => { for (const [n, v] of Object.entries(way)) face[shapeAt(n as (typeof FACE)[number])] = v; });
    };
    const from = (e: PointerEvent) => { const r = eyes.getBoundingClientRect(); const part = (v: number) => Math.min(1, Math.max(-1, v)); to(part(((e.clientX - r.x) / r.width) * 2 - 1), part(((e.clientY - r.y) / r.height) * 2 - 1)); };
    eyes.onpointerdown = (e) => { if (e.button) return; eyes.setPointerCapture(e.pointerId); from(e); };
    eyes.onpointermove = (e) => { if (eyes.hasPointerCapture(e.pointerId)) from(e); };
    eyes.onpointerup = () => keep("Turn the eyes", shapes);
    eyes.onkeydown = (e) => {
      const by = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      const at = (n: string) => Number(eyes.style.getPropertyValue(n) || 0);
      to(Math.min(1, Math.max(-1, at("--x") + by[0]!)), Math.min(1, Math.max(-1, at("--y") + by[1]!)));
      keep("Turn the eyes", shapes);
    };
    return eyes;
  };

  const every = slider({ label: "Blinks about every", min: 1, max: 10, step: 0.5, value: 3.5, show: (v) => `${v} s` });
  const wide = slider({ label: "How wide the mouth opens", min: 0.3, max: 2, step: 0.05, value: 1, show: percent });

  const build = () => {
    const { face } = studio.character.source;
    sliders.clear();
    if (!face) {
      box.replaceChildren(h("p", { class: "hint" }, NO_FACE), h("p", { class: "hint" }, "Characters from VRoid, Character Creator, MetaHuman and phones often have face shapes. Bring one in, or try it with the sample."),
        h("div", { class: "buttons" }, h("button", { class: "primary", onclick: () => void studio.attempt(async () => { studio.wear(await (await characters(studio.store)).find((c) => c.id === "mannequin-face")!.load()); }) }, "Use the mannequin with a face")));
      return;
    }
    const any = (name: Expression) => name === "neutral" || expressionOf(name).some((v, i) => v > 0.2 && face.has.has(i));
    const group = ([name, shapes]: (typeof FACE_GROUPS)[number]) => {
      const here = shapes.filter((n) => face.has.has(shapeAt(n)));
      if (!here.length) return null;
      return h("details", {}, h("summary", {}, name), ...here.map((n) => {
        const at = shapeAt(n);
        const s = slider({ label: plainShape(n), min: 0, max: 1, step: 0.01, value: 0, show: percent, onmove: (v) => live((f) => { f[at] = v; }), onset: () => keep(plainShape(n), [at]) });
        sliders.set(at, s);
        return s;
      }));
    };
    const parts: readonly (HTMLElement | null | false)[] = [
      !face.shaped && h("p", { class: "hint" }, "This character has no face shapes. Its jaw or eyes can turn, and only that is shown."),
      h("div", { class: "buttons" }, h("button", { title: "Brings the camera close. View, then The start, shows the whole body again", onclick: () => void studio.attempt(() => view.lookAtFace()) }, "Look at the face")),
      h("div", { class: "chips" }, ...(Object.keys(EXPRESSIONS) as Expression[]).filter(any).map((name) => h("button", { title: "Keys this face on the frame you see", onclick: () => void studio.attempt(() => keyFace(studio, expressionOf(name, strength), EXPRESSIONS[name][0])) }, EXPRESSIONS[name][0]))),
      slider({ label: "How strong", min: 0.1, max: 1, step: 0.05, value: strength, show: percent, onmove: (v) => { strength = v; } }),
      h("div", { class: "buttons" }, h("button", { title: "Keeps the face on this frame under a name", onclick: () => void studio.attempt(async () => { const name = await askName("Name for this face", "My face"); if (name) await savePose(studio, name, "face"); }) }, "Keep this face")),
      saved,
      h("h2", {}, "Eyes"), h("div", { class: "eye-row" }, pad(), h("div", { class: "tool-part" },
        pick("They follow", [["", "Choose"], ["ahead", "Nothing"], ["camera", "The camera"], ["hand_l", "The left hand"], ["hand_r", "The right hand"]] as const, "", (v) => { if (v) void studio.attempt(() => followWith(studio, v as LookAt, view.look().position)); }))),
      every, h("div", { class: "buttons" }, h("button", { onclick: () => void studio.attempt(() => blinkBySelf(studio, every.value)) }, "Let it blink")),
      h("h2", {}, "Lips"), wide, h("div", { class: "buttons" }, h("button", { title: "Moves the mouth with the sound on the timeline", onclick: () => void studio.attempt(() => speakWith(studio, media, wide.value)) }, "Speak with the sound"), !media.sound && h("button", { class: "quiet-button", onclick: () => addSound() }, "Add a sound")),
      h("h2", {}, "Every part"), ...FACE_GROUPS.map(group),
    ];
    box.replaceChildren(...parts.filter((p): p is HTMLElement => Boolean(p)));
    showSaved();
    refresh();
  };
  let addSound = () => {};
  const refresh = () => {
    if (!panel.isConnected || studio.playing || view.live) return;
    const face = now();
    for (const [at, s] of sliders) s.value = face[at]!;
  };
  const panel = h("div", { class: "tool", "data-help": "faces" }, h("h2", {}, "Face"), box);
  panel.addEventListener("shown", build);
  panel.addEventListener("left", () => { view.live = null; });
  panel.addEventListener("sounds", (e) => { addSound = (e as CustomEvent<() => void>).detail; });
  studio.on("character", () => { if (panel.isConnected) build(); });
  studio.on("media", () => { if (panel.isConnected) build(); });
  studio.on("poses", () => { if (panel.isConnected) showSaved(); });
  studio.on(["frame", "motion", "play"], refresh);
  return panel;
}
