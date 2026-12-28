import { cleanKeys, countKeys, holdFrames, keysFromMotion, shiftTime, tween, type Tween, TWEEN_NAMES, TWEENS } from "../core/between";
import { everyJoint, putPart } from "../core/part";
import { Pose } from "../core/pose";
import { restMotion } from "../core/motion";
import { h, slider } from "./dom";
import { tip } from "./keys";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

/** The joints a tool works on: the picked ones, or those of the mask, or all. */
export const jointsNow = (studio: Studio): ReadonlySet<number> => (studio.picked.size ? studio.picked : studio.mask?.joints ?? everyJoint(studio.rig));

/** The pose one of these tools makes on a frame, on some joints. */
export function tweened(studio: Studio, kind: Tween, amount: number, frame: number, joints: ReadonlySet<number>): Pose {
  const made = tween(studio.rig, kind, amount, studio.round(frame));
  return putPart(studio.poseAt(frame, new Pose(studio.rig)), made, joints);
}
/** Keys a pose from between, on every joint that has keys around, so the way there and on stays as it was. */
export function keepTween(studio: Studio, kind: Tween, amount: number, label = TWEEN_NAMES[kind][0]): void {
  const frame = Math.round(studio.frame);
  studio.keyPose(label, tweened(studio, kind, amount, frame, jointsNow(studio)));
}
/** Turns the animation into one layer of a few keys. */
export function intoKeys(studio: Studio, degrees: number): number {
  const m = studio.baked();
  const layer = keysFromMotion(studio.rig, m, degrees, degrees * 0.0027);
  studio.together("Turn into keys", null, () => {
    studio.open(restMotion(studio.rig, m.name, m.frames, m.fps, m.loop));
    studio.setLayers("Turn into keys", [layer], 0);
  });
  return countKeys(layer);
}

export function betweenPanel(studio: Studio, view: Viewport): HTMLElement {
  const where = h("p", { class: "hint" });
  const sliders = TWEENS.map((kind) => {
    const [name, less, more, about] = TWEEN_NAMES[kind];
    let moved = false;
    const s = slider({
      label: name, min: -1, max: 1, step: 0.05, value: 0, title: about,
      show: (v) => (Math.abs(v) < 0.01 ? (kind === "breakdown" ? "Middle" : "") : `${v < 0 ? less : more} ${Math.round(Math.abs(v) * 100)}%`),
      onmove: (v) => { if (studio.playing || studio.preview) return; moved = true; const frame = Math.round(studio.frame); view.live = { pose: tweened(studio, kind, v, frame, jointsNow(studio)), frame }; view.redraw(); },
      onset: (v) => { view.live = null; s.value = 0; view.redraw(); if (moved) void studio.attempt(() => keepTween(studio, kind, v)); moved = false; },
    });
    if (kind !== "breakdown" && kind !== "neighbor") s.classList.add("expert");
    return s;
  });
  // Without moving it, the middle of the breakdown can be had with a button.
  const middle = h("div", { class: "buttons" }, ...([["A quarter", -0.5], ["Half way", 0], ["Three quarters", 0.5]] as const).map(([name, v]) =>
    h("button", { title: "Keys the pose this far from the key before to the key after", onclick: () => void studio.attempt(() => keepTween(studio, "breakdown", v)) }, name)));

  const by = h("input", { type: "number", step: "1", value: "2", "aria-label": "Frames" });
  const shift = (way: 1 | -1) => () => void studio.attempt(() => {
    const m = studio.baked();
    const only = studio.picked.size || studio.mask ? jointsNow(studio) : null;
    studio.open(shiftTime(studio.rig, m, only, way * Math.max(1, Math.round(by.valueAsNumber || 1))), "Shift in time");
  });
  const hold = (every: number) => () => void studio.attempt(() => studio.open(holdFrames(studio.rig, studio.baked(), every, studio.picked.size || studio.mask ? jointsNow(studio) : null), `Hold ${every} frames`));
  const near = slider({ label: "How near", min: 0.2, max: 6, step: 0.1, value: 1.5, show: (v) => `${v.toFixed(1)}°`, title: "How far a joint may be off what it did. Less gives more keys" });
  const keys = h("button", { title: "Makes a few keys of an animation that has a pose on every frame, so it can be changed key by key", onclick: () => void studio.attempt(() => { const n = intoKeys(studio, near.value); studio.say(`${n} keys now. The timeline shows them.`); }) }, "Turn into keys");
  const clean = h("button", { title: "Takes away keys that change nothing", onclick: () => cleanUp(studio) }, "Clean keys");

  const refresh = () => {
    const { from, to } = studio.round(Math.round(studio.frame));
    const n = studio.picked.size;
    where.textContent = studio.preview ? "Keep or discard the preview first." : `Frame ${Math.round(studio.frame)}, between ${from} and ${to}. Works on ${n === 1 ? studio.rig.bones[studio.selected]!.name : n ? `${n} joints` : studio.mask ? studio.mask.name.toLowerCase() : "the whole body"}.`;
  };
  studio.on(["frame", "selection", "mask", "motion"], () => { if (panel.isConnected && !studio.playing) refresh(); });
  const panel = h("div", { class: "tool", "data-help": "timeline#in-between-tools" }, h("h2", {}, "In between"), where, sliders[0]!, middle, ...sliders.slice(1),
    h("h2", {}, "Timing"),
    h("div", { class: "inline" }, h("button", { title: "Plays the picked joints earlier than the rest", onclick: shift(-1) }, "Earlier"), by, h("button", { title: "Plays the picked joints later than the rest, so they follow through", onclick: shift(1) }, "Later")),
    h("div", { class: "buttons expert" }, h("span", { class: "quiet" }, "Hold each pose for"), ...[2, 3, 4].map((n) => h("button", { title: `Holds every pose for ${n} frames, as drawn animation does`, onclick: hold(n) }, String(n))), h("span", { class: "quiet" }, "frames")),
    h("h2", {}, "Keys"), near, h("div", { class: "buttons" }, keys, clean),
    h("p", { class: "hint" }, `${tip("toward_before", "Toward the key before")}, ${tip("toward_after", "toward the key after")}.`));
  panel.addEventListener("shown", refresh);
  panel.addEventListener("left", () => { view.live = null; });
  return panel;
}
export function cleanUp(studio: Studio, degrees = 0.2): string {
  const before = countKeys(studio.layers[studio.layer]!);
  studio.changeLayer("Clean keys", (l) => cleanKeys(l, degrees));
  const gone = before - countKeys(studio.layers[studio.layer]!);
  const text = gone ? `Took ${gone} of ${before} keys away.` : "Every key is needed.";
  studio.say(text);
  return text;
}
