import { Box3, type Object3D, Vector3 } from "three";
import { strToU8, zipSync } from "fflate";
import { standing } from "../core/blend";
import type { Side } from "../core/humanoid";
import { canOpen, pieceOf, sortFiles, stemOf } from "../core/bundle";
import { has, openModel } from "../core/import";
import { type Motion, sampleMotion, withFrames } from "../core/motion";
import { Pose } from "../core/pose";
import { inPlace } from "../core/retarget";
import { Director } from "../labs/director";
import { planSheet, sheetJson } from "../labs/sprites";
import { attach, closeHand, holdWithBoth, NO_OFFSET, type Offset, PROPS } from "../labs/weapons";
import { check, filesButton, h, percent, pick, slider } from "./dom";
import { verdict } from "./panels";
import { drawSheet, fileName, pngOf, saveFile } from "./photo";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

const RAD = Math.PI / 180;

export function spritePanel(studio: Studio, view: Viewport): HTMLElement {
  const set = { directions: 8, every: 3, cell: 128, pitch: 30 };
  let sheet: { canvas: HTMLCanvasElement; json: string; name: string } | null = null;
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
      sheet = { canvas, name, json: sheetJson(p, m, `${name}.png`) };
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
    const { canvas, json, name } = sheet!;
    const png = new Uint8Array(await (await pngOf(canvas)).arrayBuffer());
    saveFile(new Blob([zipSync({ [`${name}.png`]: [png, { level: 0 }], [`${name}.json`]: strToU8(json) }) as BlobPart]), `${name}.zip`);
    studio.say(`Saved ${name}.zip with the sheet and its frame list.`);
  }) }, "Save sheet and frame list"));
  const panel = h("div", { class: "tool" }, h("h2", {}, "Turn it into sprites"), h("p", { class: "hint" }, "He plays on the spot, seen by one still camera. Each direction gets a row."),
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

export function weaponPanel(studio: Studio, view: Viewport): HTMLElement {
  interface Held { kind: string; thing: Object3D | null; second: Vector3 | null; offset: Offset; closed: number }
  const empty = (): Held => ({ kind: "none", thing: null, second: null, offset: NO_OFFSET, closed: 1 });
  const hands: Record<Side, Held> = { r: empty(), l: empty() };
  const own = new Map<string, { name: string; make: () => Object3D }>();
  let side: Side = "r";
  let both = false;
  let base: Motion | null = null;
  let mine = false;
  let timer = 0;

  const refit = () => {
    const now = base ?? studio.baked();
    let m = now;
    for (const s of ["r", "l"] as const) if (hands[s].thing && hands[s].closed) m = closeHand(studio.rig, m, s, hands[s].closed);
    const holder = hands[side];
    const free = side === "r" ? "l" : "r";
    if (both && holder.second && !hands[free].thing) {
      m = holdWithBoth(studio.rig, m, side, holder.second, holder.offset);
      m = closeHand(studio.rig, m, free, holder.closed);
    }
    base = m === now ? null : now;
    mine = true;
    studio.setPreview(m === now ? null : m);
    mine = false;
  };
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => void studio.attempt(refit), 90); };
  const hang = (s: Side) => { const { thing, offset, kind } = hands[s]; if (thing) thing.userData = { held: { prop: kind, side: s, offset } }; if (thing) attach(studio.character.source, s, thing, offset); view.redraw(); };
  const hold = (id: string) => {
    hands[side].thing?.removeFromParent();
    const kind = PROPS.find((p) => p.id === id);
    const made = kind?.make() ?? own.get(id)?.make() ?? null;
    hands[side] = { ...empty(), kind: id, thing: made, second: kind?.second ?? null };
    if (!kind?.second) both = false;
    hang(side);
    soon();
    show();
  };
  const place = h("div", { class: "tool-part" });
  const choose = h("div", { class: "tool-part" });
  const tabs = h("div", { class: "tabs" });
  const show = () => {
    const held = hands[side];
    tabs.replaceChildren(...([["r", "Right hand"], ["l", "Left hand"]] as const).map(([s, name]) =>
      h("button", { "aria-selected": String(s === side), onclick: () => { side = s; both = false; show(); soon(); } }, name)));
    choose.replaceChildren(
      pick("Holds", [["none", "Nothing"], ...PROPS.map((p) => [p.id, p.name] as const), ...[...own].map(([id, o]) => [id, o.name] as const)], held.kind, hold),
      filesButton("Import a prop", (files) => void studio.attempt(async () => {
        const { models, beside, left } = await sortFiles(files.map((f) => pieceOf(f.name, f)));
        if (!models.length) throw new Error(left[0] ? `"${left[0].path}" cannot be opened here. ${left[0].why}` : "There is no model in this. Bring in a GLB, FBX or OBJ file, or a ZIP that holds one.");
        let id = "";
        for (const piece of models) {
          const { model, unit, name } = await openModel(piece, beside);
          if (!has(model, "isMesh")) throw new Error(`"${name}" has no shape to hold.`);
          const long = new Box3().setFromObject(model).getSize(new Vector3());
          const most = Math.max(long.x, long.y, long.z);
          // Many files say metres and mean centimetres. Nothing held in a hand is as long as a house.
          model.children[0]!.scale.multiplyScalar([unit, 0.01, 0.0254, 0.001].find((s) => most * s > 0.02 && most * s < 5) ?? 1 / most);
          id = crypto.randomUUID();
          own.set(id, { name: stemOf(piece.path), make: () => model.clone(true) });
        }
        hold(id);
        if (models.length > 1) studio.say(`Added ${models.length} things to hold. Choose between them under Holds.`);
      }), { accept: canOpen, many: true, title: "GLB, FBX, OBJ and others, with their pictures, or a ZIP" }));
    place.hidden = !held.thing;
    if (!held.thing) return;
    const nudge = (what: "move" | "turn", k: number, v: number) => {
      const next = [...held.offset[what]] as [number, number, number];
      next[k] = v;
      held.offset = { ...held.offset, [what]: next };
      hang(side);
      if (both) soon();
    };
    place.replaceChildren(
      check("Hold it with both hands", both, (on) => { both = on; soon(); }, held.second ? "The free hand reaches for a second grip, as far as the arm allows" : "This is made for one hand"),
      slider({ label: "Closed fingers", min: 0, max: 1, step: 0.05, value: held.closed, show: percent, onmove: (v) => { held.closed = v; soon(); } }),
      h("details", {}, h("summary", {}, "Adjust the grip"), h("div", { class: "tool-part" },
        ...["Sideways", "Along the grip", "Forward"].map((label, k) => slider({ label, min: -0.3, max: 0.3, step: 0.005, value: held.offset.move[k]!, show: (v) => `${(v * 100).toFixed(1)} cm`, onmove: (v) => nudge("move", k, v) })),
        ...["Tip", "Twist", "Roll"].map((label, k) => slider({ label, min: -180, max: 180, step: 1, value: held.offset.turn[k]!, show: (v) => `${v}°`, onmove: (v) => nudge("turn", k, v) })))));
    place.querySelector("input")!.disabled = !held.second;
  };
  const cameras = h("div", { class: "tabs" });
  const look = (mode: Viewport["cameraMode"]) => {
    view.setCamera(mode);
    cameras.replaceChildren(...([["free", "Free"], ["shoulder", "Over the shoulder"], ["eyes", "First person"]] as const).map(([m, name]) =>
      h("button", { "aria-selected": String(m === mode), onclick: () => look(m) }, name)));
  };
  studio.on("motion", () => { if (!mine && !studio.preview) base = null; });
  studio.on("character", () => {
    if (studio.body.fourLegged) for (const s of ["r", "l"] as const) { hands[s].thing?.removeFromParent(); hands[s] = empty(); }
    for (const s of ["r", "l"] as const) hang(s);
    show();
  });
  const panel = h("div", { class: "tool" }, h("h2", {}, "Put something in his hands"), tabs, choose, place,
    h("h2", {}, "Camera"), cameras, h("p", { class: "hint" }, "What he holds is in the file when you export with the character."), verdict(studio, "Keep the grip", "Hold a weapon"));
  panel.addEventListener("left", () => look("free"));
  show();
  look("free");
  return panel;
}

const MOVES = [["Jump_Start", "Jump"], ["Roll", "Roll"], ["Punch_Cross", "Punch"], ["Sword_Attack", "Swing"], ["Interact", "Reach out"]] as const;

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
  const perform = (n: number) => { if (director && MOVES[n]) director.perform(studio.libraryMotion(MOVES[n][0])); };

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

  const panel = h("div", { class: "tool" }, h("h2", {}, "Steer him live"),
    h("p", { class: "hint" }, "Walk with W A S D or the arrow keys, and hold Shift to run. R starts and stops recording, Esc lets go."),
    h("div", { class: "buttons" }, start, record),
    h("div", { class: "buttons" }, MOVES.map(([, name], n) => h("button", { title: `Key ${n + 1}`, onclick: (e: Event) => { perform(n); (e.currentTarget as HTMLElement).blur(); } }, name))),
    h("h2", {}, "Takes"), list);
  panel.addEventListener("left", () => { release(); view.setPerformers([]); });
  studio.on("character", () => { release(); takes.length = 0; view.setPerformers([]); show(); });
  show();
  return panel;
}
