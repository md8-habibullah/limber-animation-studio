import { Vector3 } from "three";
import { standing } from "../core/blend";
import type { Side } from "../core/humanoid";
import { canOpen, pieceOf } from "../core/bundle";
import { type Motion, sampleMotion, withFrames } from "../core/motion";
import { Pose } from "../core/pose";
import { inPlace } from "../core/retarget";
import { Director } from "../labs/director";
import { MOVES } from "../labs/recipes";
import { planSheet } from "../labs/sprites";
import { fileName } from "../labs/targets";
import { check, filesButton, h, percent, pick, slider } from "./dom";
import type { Hands } from "./hands";
import { verdict } from "./panels";
import { saveFile } from "./computer";
import { drawSheet, sheetFile } from "./photo";
import type { Grip, Studio } from "./studio";
import type { Viewport } from "./viewport";

const RAD = Math.PI / 180;

export function spritePanel(studio: Studio, view: Viewport): HTMLElement {
  const set = { directions: 8, every: 3, cell: 128, pitch: 30 };
  let sheet: { file: Blob; name: string } | null = null;
  let timer = 0;
  const size = h("p", { class: "hint" });
  const small = h("canvas", { class: "sprite", width: 128, height: 128, "aria-label": "The sprite playing" });
  const whole = h("div", { class: "sheet-view" });
  const result = h("div", { class: "tool-part", hidden: true });
  const motion = () => inPlace(studio.rig, studio.baked());
  const plan = () => planSheet(studio.shown, set.every, set.directions, set.cell);
  const measure = () => {
    try {
      const p = plan();
      size.textContent = `${p.frames.length} frames in ${p.directions} ${p.directions === 1 ? "direction" : "directions"}: ${p.width} by ${p.height} pixels.`;
      size.classList.remove("wrong");
      go.disabled = false;
    } catch (error) {
      size.textContent = (error as Error).message;
      size.classList.add("wrong");
      go.disabled = true;
    }
  };
  const go = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
    studio.setPlaying(false);
    go.disabled = true;
    try {
      const p = plan();
      const m = motion();
      const canvas = await drawSheet(view, studio, m, p, set.pitch * RAD, (done) => { go.textContent = `Drawing, ${percent(done)}`; });
      const name = fileName(`${m.name} sprites`);
      sheet = { name, file: await sheetFile(canvas, p, m, name) };
      whole.replaceChildren(canvas);
      result.hidden = false;
      clearInterval(timer);
      let n = 0;
      const ink = small.getContext("2d")!;
      small.width = small.height = p.cell;
      timer = window.setInterval(() => {
        n = (n + 1) % (p.frames.length * p.directions);
        ink.clearRect(0, 0, p.cell, p.cell);
        ink.drawImage(canvas, (n % p.frames.length) * p.cell, Math.floor(n / p.frames.length) * p.cell, p.cell, p.cell, 0, 0, p.cell, p.cell);
      }, (1000 / m.fps) * set.every);
    } finally {
      go.textContent = "Draw the sheet";
      measure();
    }
  }) }, "Draw the sheet");
  result.append(small, whole, h("button", { onclick: () => void studio.attempt(async () => {
    const as = await saveFile(sheet!.file, `${sheet!.name}.zip`);
    if (as) studio.say(`Saved ${as} with the sheet and its frame list.`);
  }) }, "Save sheet and frame list"));
  const panel = h("div", { class: "tool" }, h("h2", {}, "Turn it into sprites"), h("p", { class: "hint" }, "The character plays on the spot, seen by one still camera. Each direction gets a row."),
    pick("Directions", [["1", "1, facing the camera"], ["4", "4"], ["8", "8"], ["16", "16"]], "8", (v) => { set.directions = Number(v); measure(); }),
    pick("Camera", [["0", "From the side"], ["30", "Three-quarter"], ["45", "High"], ["75", "From above"]], "30", (v) => { set.pitch = Number(v); }),
    pick("Size of each picture", ["48", "64", "96", "128", "256", "512"].map((v) => [v, `${v} by ${v} pixels`] as const), "128", (v) => { set.cell = Number(v); measure(); }),
    slider({ label: "Take a picture every", min: 1, max: 8, step: 1, value: set.every, show: (v) => (v === 1 ? "frame" : `${v} frames`), onmove: (v) => { set.every = v; measure(); } }),
    size, go, result);
  studio.on("motion", measure);
  panel.addEventListener("left", () => clearInterval(timer));
  measure();
  return panel;
}

export function weaponPanel(studio: Studio, view: Viewport, hands: Hands): HTMLElement {
  let side: Side = "r";
  let mine = false;
  let timer = 0;
  /** What the fingers were closed on last, so that nothing is worked out twice. */
  let gripped: unknown = null;

  const refit = () => {
    if (gripped === studio.held || !panel.isConnected) return;
    gripped = studio.held;
    mine = true;
    try {
      studio.setPreview(null);
      const base = hands.open();
      const m = hands.close(base, studio.held);
      studio.setPreview(m === base ? null : m);
    } finally { mine = false; }
  };
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => void studio.attempt(refit), 90); };
  const change = (label: string, grip: Grip, run: string | null = null) => { studio.setHeld(label, grip, run); soon(); };
  const nameOf = (kind: string) => hands.kinds.find(([id]) => id === kind)?.[1] ?? "Something";
  const hold = (kind: string) => { change(kind === "none" ? "Empty the hand" : `Hold ${nameOf(kind)}`, hands.with(side, kind === "none" ? null : kind)); show(); };

  const place = h("div", { class: "tool-part" });
  const choose = h("div", { class: "tool-part" });
  const tabs = h("div", { class: "tabs" });
  const show = () => {
    const held = studio.held[side];
    tabs.replaceChildren(...([["r", "Right hand"], ["l", "Left hand"]] as const).map(([s, name]) =>
      h("button", { "aria-selected": String(s === side), onclick: () => { side = s; show(); } }, name)));
    choose.replaceChildren(
      pick("Holds", [["none", "Nothing"], ...hands.kinds], held?.kind ?? "none", hold),
      filesButton("Import a prop", (files) => void studio.attempt(async () => {
        const ids = await hands.bring(files.map((f) => pieceOf(f.name, f)));
        hold(ids.at(-1)!);
        if (ids.length > 1) studio.say(`Added ${ids.length} things to hold. Choose between them under Holds.`);
      }), { accept: canOpen, many: true, title: "GLB, FBX, OBJ and others, with their pictures, or a ZIP" }));
    place.hidden = !held;
    if (!held) return;
    const second = hands.second(held.kind);
    const nudge = (what: "move" | "turn", k: number, v: number) => {
      const now = studio.held[side]!;
      const next = [...now.offset[what]] as [number, number, number];
      next[k] = v;
      change("Adjust the grip", hands.with(side, now.kind, { offset: { ...now.offset, [what]: next } }), "grip");
    };
    place.replaceChildren(
      check("Hold it with both hands", studio.held.both === side, (on) => change(on ? "Hold with both hands" : "Hold with one hand", { ...studio.held, both: on ? side : null }), second ? "The free hand reaches for a second grip, as far as the arm allows" : "This is made for one hand"),
      slider({ label: "Closed fingers", min: 0, max: 1, step: 0.05, value: held.closed, show: percent, onmove: (closed) => change("Close the fingers", hands.with(side, held.kind, { closed }), "grip") }),
      h("details", {}, h("summary", {}, "Adjust the grip"), h("div", { class: "tool-part" },
        ...["Sideways", "Along the grip", "Forward"].map((label, k) => slider({ label, min: -0.3, max: 0.3, step: 0.005, value: held.offset.move[k]!, show: (v) => `${(v * 100).toFixed(1)} cm`, onmove: (v) => nudge("move", k, v) })),
        slider({ label: "Size", min: 0.3, max: 3, step: 0.01, value: held.offset.size ?? 1, show: percent, onmove: (size) => { const n = studio.held[side]!; change("Size of a thing", hands.with(side, n.kind, { offset: { ...n.offset, size } }), "size"); } }),
        ...["Tip", "Twist", "Roll"].map((label, k) => slider({ label, min: -180, max: 180, step: 1, value: held.offset.turn[k]!, show: (v) => `${v}°`, onmove: (v) => nudge("turn", k, v) })))));
    place.querySelector("input")!.disabled = !second;
  };
  const cameras = h("div", { class: "tabs" });
  const look = (mode: Viewport["cameraMode"]) => {
    view.setCamera(mode);
    cameras.replaceChildren(...([["free", "Free"], ["shoulder", "Over the shoulder"], ["eyes", "First person"]] as const).map(([m, name]) =>
      h("button", { "aria-selected": String(m === mode), onclick: () => look(m) }, name)));
  };
  // While a slider is dragged it is the one that changed this, and drawing it anew would take it away.
  studio.on(["held", "character"], () => { if (!place.contains(document.activeElement)) show(); });
  studio.on("motion", () => { if (!mine && !studio.preview) gripped = studio.held; });
  const panel = h("div", { class: "tool" }, h("h2", {}, "Put something in the hands"), tabs, choose, place,
    h("h2", {}, "Camera"), cameras, h("p", { class: "hint" }, "What is held is in the file when you export with the character."),
    verdict(studio, "Keep the grip", () => { studio.setPreview(null); hands.hold("Close the hands", studio.held); }));
  panel.addEventListener("left", () => look("free"));
  show();
  look("free");
  return panel;
}

export function directorPanel(studio: Studio, view: Viewport): HTMLElement {
  interface Take { name: string; motion: Motion; shown: boolean }
  const takes: Take[] = [];
  const keys = new Set<string>();
  let director: Director | null = null;
  let recording: Pose[] | null = null;
  let clock = 0;
  let number = 0;
  let onStage: Take | null = null;

  const start = h("button", { class: "primary", onclick: () => void studio.attempt(() => (director ? release() : takeOver())) });
  const record = h("button", { onclick: () => (recording ? cut() : roll()) });
  const list = h("ul", { class: "rows takes" });
  const cast = () => view.setPerformers(takes.filter((t) => t.shown && t !== onStage).map((t) => t.motion));
  const show = () => {
    start.textContent = director ? "Let go" : "Take control";
    record.disabled = !director;
    record.textContent = recording ? "Stop recording" : "Record a take";
    record.classList.toggle("primary", Boolean(recording));
    list.replaceChildren(...takes.map((t) => h("li", {},
      check("", t.shown, (on) => { t.shown = on; cast(); }, `Show ${t.name} beside the others`),
      h("button", { class: "row", title: "Open this take on the stage", onclick: () => { release(); onStage = t; studio.open(t.motion, `Open ${t.name}`); cast(); studio.setPlaying(true); } },
        h("span", {}, t.name), h("small", {}, `${((t.motion.frames - 1) / t.motion.fps).toFixed(1)} s`)),
      h("button", { class: "quiet-button", "aria-label": `Delete ${t.name}`, onclick: () => { takes.splice(takes.indexOf(t), 1); cast(); show(); } }, "Delete"))));
    if (!takes.length) list.append(h("li", { class: "empty" }, "No takes yet. Record one, then record another beside it so the two can meet."));
  };
  const takeOver = () => {
    studio.setPreview(null);
    studio.setPlaying(false);
    studio.select(-1);
    onStage = null;
    director = new Director(studio.rig, ...(["Idle_Loop", "Walk_Loop", "Jog_Fwd_Loop"].map((id) => studio.libraryMotion(id)) as [Motion, Motion, Motion]));
    clock = 0;
    view.live = { pose: director.pose, frame: 0 };
    cast();
    show();
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const release = () => {
    if (recording) cut();
    director = null;
    keys.clear();
    view.live = null;
    view.redraw();
    studio.emit("frame");
    show();
  };
  const roll = () => {
    recording = [new Pose(studio.rig).copy(director!.pose)];
    view.live!.frame = 0;
    show();
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const cut = () => {
    if (recording && recording.length > 5) takes.push({ name: `Take ${++number}`, shown: true, motion: { ...withFrames(studio.motion, recording, { name: `Take ${number}`, loop: false, fps: 30 }) } });
    recording = null;
    cast();
    show();
  };
  const perform = (n: number) => { if (director && MOVES[n]) director.perform(studio.libraryMotion(MOVES[n][1])); };

  view.onTick = (seconds) => {
    if (!director) return;
    clock += seconds;
    const others = new Pose(studio.rig);
    for (; clock >= 1 / 30; clock -= 1 / 30) {
      const ahead = view.lookingAlong();
      const side = new Vector3(-ahead.z, 0, ahead.x);
      const [f, s] = [Number(keys.has("KeyW") || keys.has("ArrowUp")) - Number(keys.has("KeyS") || keys.has("ArrowDown")), Number(keys.has("KeyD") || keys.has("ArrowRight")) - Number(keys.has("KeyA") || keys.has("ArrowLeft"))];
      const live = view.live!;
      const near = takes.filter((t) => t.shown).map((t) => standing(studio.body, sampleMotion({ ...t.motion, loop: false }, live.frame, others)).place);
      director.step({ x: ahead.x * f + side.x * s, z: ahead.z * f + side.z * s, run: keys.has("ShiftLeft") || keys.has("ShiftRight") }, near);
      live.frame++;
      recording?.push(new Pose(studio.rig).copy(director.pose));
      if (recording && recording.length > 30 * 60) { cut(); studio.say("Stopped at one minute, the longest a take can be."); }
    }
    view.redraw();
  };
  const press = (e: KeyboardEvent, down: boolean) => {
    if (!director || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest?.("input:not([type=checkbox]), select")) return;
    const steers = /^(Key[WASD]|Arrow\w+|Shift\w+)$/.test(e.code);
    const move = /^Digit([1-5])$/.exec(e.code);
    if (!steers && !move && e.code !== "KeyR" && e.code !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (steers) { if (down) keys.add(e.code); else keys.delete(e.code); }
    if (!down || e.repeat) return;
    if (move) perform(Number(move[1]) - 1);
    if (e.code === "KeyR") { if (recording) cut(); else roll(); }
    if (e.code === "Escape") release();
  };
  addEventListener("keydown", (e) => press(e, true), true);
  addEventListener("keyup", (e) => press(e, false), true);
  addEventListener("blur", () => keys.clear());

  const panel = h("div", { class: "tool" }, h("h2", {}, "Steer it live"),
    h("p", { class: "hint" }, "Walk with W A S D or the arrow keys, and hold Shift to run. R starts and stops recording, Esc lets go."),
    h("div", { class: "buttons" }, start, record),
    h("div", { class: "buttons" }, MOVES.map(([, , name], n) => h("button", { title: `Key ${n + 1}`, onclick: (e: Event) => { perform(n); (e.currentTarget as HTMLElement).blur(); } }, name))),
    h("h2", {}, "Takes"), list);
  panel.addEventListener("left", () => { release(); view.setPerformers([]); });
  studio.on("character", () => { release(); takes.length = 0; view.setPerformers([]); show(); });
  show();
  return panel;
}
