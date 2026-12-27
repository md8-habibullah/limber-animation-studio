import { Euler, Quaternion, Vector3 } from "three";
import { standing } from "../core/blend";
import { flatten, type Layer, newLayer } from "../core/layers";
import { mirrorPose } from "../core/mirror";
import type { Side } from "../core/humanoid";
import type { Motion } from "../core/motion";
import { Pose } from "../core/pose";
import { giveWeight, NO_WEIGHT, type Weight } from "../labs/recipes";
import { fallOnto, getUp, type Landing, lyingOn, simulateFall } from "../labs/ragdoll";
import { type HandShape, handShape } from "../labs/weapons";
import { canOpen } from "../core/bundle";
import { finds } from "../commands/words";
import { castPanel } from "./cast";
import { characters } from "./characters";
import type { Desk } from "./desk";
import { askToDelete, breathe, check, filesButton, h, percent, pick, slider } from "./dom";
import { tip } from "./keys";
import type { Importer } from "./importer";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

const DEG = 180 / Math.PI;

export function libraryPanel(studio: Studio, importer: Importer): HTMLElement {
  let tab: "Library" | "My animations" | "Characters" = "Library";
  let category = "All";
  let current = "";
  const search = h("input", { type: "search", placeholder: "Search animations", "aria-label": "Search animations", oninput: () => list() });
  const names = ["All", ...new Set(studio.library.index.clips.map((c) => c.category))];
  const filter = pick("Show", names.map((n) => [n, n] as const), "All", (v) => { category = v; list(); });
  const rows = h("ul", { class: "rows" });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const worn = h("div", { class: "cast" });
  const cast = castPanel(studio, importer);
  const filters = h("div", { class: "filters" }, search, filter);
  const bring = h("div", { class: "door-more" }, filesButton("Import animations", (files) => void importer.bringFiles(files, "motions"), { accept: canOpen, many: true, title: "FBX, GLB, BVH or VRMA files, or a ZIP" }), h("small", {}, "or drop them anywhere"));

  const list = () => {
    tabs.replaceChildren(...(["Library", "My animations", "Characters"] as const).map((name) =>
      h("button", { role: "tab", "aria-selected": String(tab === name), onclick: () => { tab = name; list(); } }, name)));
    const mine = tab === "My animations";
    filter.hidden = tab !== "Library";
    bring.hidden = !mine;
    cast.hidden = tab !== "Characters";
    rows.hidden = worn.hidden = filters.hidden = tab === "Characters";
    if (tab === "Characters") return;
    const words = search.value.split(/\s+/).filter(Boolean);
    const fits = (name: string) => words.every((w) => finds(w, name));
    if (mine) {
      const own = studio.saved.filter((s) => fits(s.motion.name));
      rows.replaceChildren(...own.map((s) => h("li", {},
        h("button", { class: "row", "aria-pressed": String(current === s.id), onclick: () => { current = s.id; void studio.attempt(() => studio.openSaved(s)); list(); } },
          h("span", {}, s.motion.name), h("small", {}, `${s.motion.frames} frames`)),
        h("button", { class: "quiet-button", "aria-label": `Delete ${s.motion.name}`, title: "Delete from this browser", onclick: () => {
          void studio.attempt(async () => { if (await askToDelete(`Delete "${s.motion.name}"?`, "It is deleted from this browser. This cannot be undone.")) await studio.forget(s); });
        } }, "Delete"))));
      if (!own.length) rows.append(h("li", { class: "empty" }, studio.saved.length ? "No animation of yours has that name." : "Nothing here yet. Bring in animations, or use Save in the top bar to keep what is on the stage."));
      return;
    }
    const clips = studio.library.index.clips.filter((c) => (category === "All" || c.category === category) && fits(`${c.name} ${c.category}`));
    rows.replaceChildren(...clips.map((c) => h("li", {},
      h("button", { class: "row", "aria-pressed": String(current === c.id), title: c.travels > 0.1 ? `Travels ${c.travels} m` : "Stays on the spot", onclick: () => {
        current = c.id;
        void studio.attempt(() => { studio.openClip(c.id); studio.setPlaying(true); });
        list();
      } }, h("span", {}, c.name), h("small", {}, `${(c.frames / c.fps).toFixed(1)} s`)))));
    if (!clips.length) rows.append(h("li", { class: "empty" }, "No animation matches. Try one word, such as walk or sword."));
  };

  const people = async () => {
    const all = await characters(studio.store);
    worn.replaceChildren(pick("Character", [...(all.some((c) => c.id === studio.character.id) ? [] : [[studio.character.id, studio.character.name] as const]), ...all.map((c) => [c.id, c.name] as const)], studio.character.id, (id) =>
      void studio.attempt(async () => studio.wear(await all.find((c) => c.id === id)!.load()))));
  };
  studio.on("saved", list);
  studio.on(["character", "cast"], () => void people());
  list();
  void people();
  return h("aside", { class: "panel library", "aria-label": "Library" }, tabs, filters, bring, rows, worn, cast);
}

const keyCount = (l: Layer) => {
  const n = [...l.rot.values(), ...l.pos.values()].reduce((sum, k) => sum + k.length, 0);
  return n === 1 ? "1 key" : `${n} keys`;
};

/** The keep-or-discard buttons every tool with a preview ends in. Keeping needs a name for the step, or a way of its own. */
export function verdict(studio: Studio, keep: string, as: string | (() => void)): HTMLElement {
  const el = h("div", { class: "buttons verdict" },
    h("button", { class: "primary", onclick: () => void studio.attempt(() => { const m = studio.preview; if (!m) return; if (typeof as === "string") studio.open(m, as); else as(); }) }, keep),
    h("button", { onclick: () => studio.setPreview(null) }, "Discard"));
  const show = () => { el.hidden = !studio.preview; };
  studio.on("motion", show);
  show();
  return el;
}

export function posePanel(studio: Studio, view: Viewport, desk: Desk): HTMLElement {
  const title = h("h2", {});
  const numbers = h("div", { class: "numbers" });
  const turns = ["X", "Y", "Z"].map((axis) => {
    const input = h("input", { type: "number", step: "1", "aria-label": `Turn about ${axis}, in degrees`, onchange: () => setTurn() });
    numbers.append(h("label", {}, axis, input));
    return input;
  });
  const restOf = (bone: number) => new Quaternion().fromArray(studio.rig.bones[bone]!.restRot);
  const setTurn = () => void studio.attempt(() => {
    const bone = studio.selected;
    const pose = studio.poseAt(Math.round(studio.frame), new Pose(studio.rig));
    const [x, y, z] = turns.map((t) => (t.valueAsNumber || 0) / DEG) as [number, number, number];
    restOf(bone).multiply(new Quaternion().setFromEuler(new Euler(x, y, z))).toArray(pose.rot, bone * 4);
    studio.keyPose("Turn joint", pose);
  });
  const modes = h("div", { class: "tabs" });
  const showModes = () => modes.replaceChildren(...([["Turn", "rotate", tip("turn_joints", "Turn joints")], ["Move", "translate", tip("move_limbs", "Move hands, feet, hips and the whole body")]] as const).map(([name, mode, tip]) =>
    h("button", { title: tip, "aria-selected": String(view.moving === (mode === "translate")), onclick: () => { view.setMode(mode); showModes(); } }, name)));
  const mode = (to: "rotate" | "translate") => () => { view.setMode(to); showModes(); };

  /** The hand that is picked, or whose finger is, when it has fingers. */
  let hands: { rig: unknown; joints: Record<Side, readonly number[]> } | null = null;
  const handPicked = (): Side | null => {
    if (hands?.rig !== studio.rig) {
      const of = (s: Side) => { const wrist = studio.body.find(`hand_${s}`), fingers = wrist < 0 ? [] : handShape(studio.rig, s, "open"); return fingers.length ? [wrist, ...fingers.map(([bone]) => bone)] : []; };
      hands = { rig: studio.rig, joints: { l: of("l"), r: of("r") } };
    }
    return (["l", "r"] as const).find((s) => hands!.joints[s].includes(studio.selected)) ?? null;
  };
  const hand = pick<HandShape | "">("Hand shape", [["", "Choose"], ["open", "Open"], ["relaxed", "Relaxed"], ["fist", "Fist"], ["point", "Pointing"], ["thumb_up", "Thumb up"], ["peace", "Two fingers"]], "", (shape) => {
    hand.querySelector("select")!.value = "";
    const side = handPicked();
    if (shape && side) void studio.attempt(() => {
      const pose = studio.poseAt(Math.round(studio.frame), new Pose(studio.rig));
      for (const [bone, turn] of handShape(studio.rig, side, shape)) turn.toArray(pose.rot, bone * 4);
      studio.keyPose("Hand shape", pose.update());
    });
  });

  let copied: Float32Array | null = null;
  let copiedFrom: unknown = null;
  const copy = () => { copied = studio.poseAt(Math.round(studio.frame), new Pose(studio.rig)).rot.slice(); copiedFrom = studio.rig; studio.say("Copied the pose on this frame."); };
  const paste = (flip: boolean) => void studio.attempt(() => {
    if (!copied || copiedFrom !== studio.rig) throw new Error("Copy a pose from this character first.");
    let pose = new Pose(studio.rig);
    pose.pos.set(studio.poseAt(Math.round(studio.frame), new Pose(studio.rig)).pos);
    pose.rot.set(copied);
    pose.update();
    if (flip) pose = mirrorPose(studio.rig, pose);
    studio.keyPose(flip ? "Paste flipped" : "Paste pose", pose);
  });

  const layers = h("ul", { class: "layers" });
  const change = (label: string, i: number, to: Partial<Layer>) => studio.setLayers(label, studio.layers.map((l, n) => (n === i ? { ...l, ...to } : l)));
  const showLayers = () => layers.replaceChildren(...studio.layers.map((l, i) => h("li", { class: i === studio.layer ? "picked" : "" },
    h("button", { class: "row", "aria-pressed": String(i === studio.layer), title: "New keys go into this layer", onclick: () => studio.pickLayer(i) },
      h("span", {}, l.name), h("small", {}, keyCount(l))),
    slider({ label: "Strength", min: 0, max: 1, step: 0.01, value: l.weight, show: percent, onset: (weight) => change("Layer strength", i, { weight }) }),
    h("div", { class: "buttons" },
      check("Mute", l.mute, (mute) => change("Mute layer", i, { mute })),
      check("Solo", l.solo, (solo) => change("Solo layer", i, { solo })),
      studio.layers.length > 1 && h("button", { class: "quiet-button", onclick: () => studio.setLayers("Delete layer", studio.layers.filter((_, n) => n !== i), 0) }, "Delete")))).reverse());

  const addLayer = () => studio.setLayers("Add layer", [...studio.layers, newLayer(`Layer ${studio.layers.length + 1}`)], studio.layers.length);
  const merge = () => studio.open(flatten(studio.rig, studio.motion, studio.layers), "Merge layers");
  const panel = h("div", { class: "tool" }, title, numbers, modes, hand,
    check("Show finger joints", view.fingers, (on) => { view.fingers = on; view.redraw(); }),
    h("div", { class: "buttons" },
      h("button", { title: tip("copy_pose"), onclick: copy }, "Copy pose"),
      h("button", { title: tip("paste_pose"), onclick: () => paste(false) }, "Paste"),
      h("button", { title: tip("paste_flipped"), onclick: () => paste(true) }, "Paste flipped")),
    h("h2", {}, "Layers"), layers,
    h("div", { class: "buttons" },
      h("button", { onclick: addLayer }, "Add layer"),
      h("button", { title: "Folds every layer into the animation", onclick: merge }, "Merge all")));
  for (const [name, run] of [["copy_pose", copy], ["paste_pose", () => paste(false)], ["paste_flipped", () => paste(true)], ["add_layer", addLayer], ["merge_layers", merge], ["turn_joints", mode("rotate")], ["move_limbs", mode("translate")]] as const) desk.byHand.set(name, run);

  const refresh = () => {
    const bone = studio.selected;
    title.textContent = bone < 0 ? "Pick a joint to pose" : studio.rig.bones[bone]!.name;
    numbers.hidden = bone < 0;
    hand.hidden = !handPicked();
    if (bone < 0 || studio.playing) return;
    const pose = studio.poseAt(studio.frame, new Pose(studio.rig));
    const turn = new Euler().setFromQuaternion(restOf(bone).invert().multiply(new Quaternion().fromArray(pose.rot, bone * 4)));
    [turn.x, turn.y, turn.z].forEach((v, k) => { if (document.activeElement !== turns[k]) turns[k]!.value = (v * DEG).toFixed(1); });
  };
  studio.on(["selection", "frame", "motion", "play"], refresh);
  studio.on("motion", showLayers);
  showModes();
  showLayers();
  refresh();
  return panel;
}

export function fallPanel(studio: Studio, view: Viewport): HTMLElement {
  const settings = { angle: 0, speed: 1.6, part: "chest", keepPose: 0.15, follow: false, rise: true, seconds: 3, kilograms: 75, land: "any" as Landing | "any" };
  const from = h("input", { type: "number", min: "0", value: "0", "aria-label": "Frame he goes limp on" });
  const local = () => new Vector3(-Math.sin(settings.angle), 0, -Math.cos(settings.angle));
  const start = () => Math.min(Math.max(Math.round(from.valueAsNumber || 0), 0), studio.motion.frames - 1);

  // Seen from above: he stands in the middle facing down the page, and the push comes in from the rim.
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "-50 -50 100 100");
  svg.innerHTML = `<circle r="46" class="rim"/><ellipse rx="15" ry="7" class="man"/><circle r="6.5" class="man"/><path d="M-3 6L0 11L3 6Z" class="man"/><g class="shove"><path d="M0 42V20" /><path d="M-5 24L0 16L5 24Z" class="tip"/><circle cy="42" r="5" class="tip"/></g>`;
  const dial = h("div", { class: "dial", tabIndex: 0, role: "slider", "aria-label": "Side the push comes from", "aria-valuemin": "0", "aria-valuemax": "359" });
  dial.append(svg);
  const side = () => ["his front", "his front left", "his left", "his back left", "his back", "his back right", "his right", "his front right"][Math.round(((settings.angle * DEG + 360) % 360) / 45) % 8]!;
  const said = h("p", { class: "hint" });
  const aim = () => {
    svg.querySelector(".shove")!.setAttribute("transform", `rotate(${-settings.angle * DEG})`);
    dial.setAttribute("aria-valuenow", String(Math.round((settings.angle * DEG + 360) % 360)));
    dial.setAttribute("aria-valuetext", `From ${side()}`);
    said.textContent = settings.speed ? `Pushed from ${side()}.` : "No push. He drops as he was moving.";
    if (panel.isConnected && !studio.preview) {
      const pose = studio.poseAt(start(), new Pose(studio.rig));
      const bone = settings.part === "chest" ? (studio.body.spine.at(-1) ?? studio.body.need("pelvis")) : studio.body.need(settings.part);
      view.showPush(bone, world(pose), settings.speed);
    } else view.showPush(0, null);
  };
  const world = (pose: Pose) => local().applyAxisAngle(new Vector3(0, 1, 0), standing(studio.body, pose).yaw);
  const point = (e: PointerEvent) => {
    const box = dial.getBoundingClientRect();
    settings.angle = Math.atan2(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2);
    aim();
  };
  dial.addEventListener("pointerdown", (e) => { dial.setPointerCapture(e.pointerId); point(e); });
  dial.addEventListener("pointermove", (e) => { if (dial.hasPointerCapture(e.pointerId)) point(e); });
  dial.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    settings.angle += (by * Math.PI) / 12;
    aim();
  });

  const go = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
    studio.setPreview(null);
    studio.setPlaying(false);
    go.disabled = true;
    go.textContent = "Working out the fall…";
    await new Promise((ok) => setTimeout(ok, 20));
    try {
      const base = studio.baked();
      const pose = studio.poseAt(start(), new Pose(studio.rig));
      const how = {
        from: start(), length: Math.round(settings.seconds * base.fps), keepPose: settings.keepPose, follow: settings.follow, kilograms: settings.kilograms,
        push: { part: settings.part, direction: world(pose), speed: settings.speed },
      };
      const onto = settings.land === "any" ? null : await fallOnto(studio.rig, base, how, settings.land, breathe);
      if (settings.land !== "any" && !onto) throw new Error(`No push close to this one makes him land on his ${settings.land}. Try another frame, side or part of the body.`);
      let fall = onto?.motion ?? await simulateFall(studio.rig, base, how);
      const landed = lyingOn(studio.rig, fall);
      if (settings.rise && landed === "back") fall = getUp(studio.rig, fall, studio.libraryMotion("LayToIdle"));
      if (settings.rise && landed !== "back") studio.say(`He landed on his ${landed}. The get-up animation starts from the back, so it was left off.`);
      studio.setPreview(fall);
      studio.seek(Math.max(0, start() - 10));
      studio.setPlaying(true);
    } finally {
      go.disabled = false;
      go.textContent = "Make him fall";
    }
  }) }, "Make him fall");

  const panel = h("div", { class: "tool" }, h("h2", {}, "Push him over"),
    h("div", { class: "inline" }, h("label", { class: "pick" }, h("span", {}, "From frame"), from),
      h("button", { onclick: () => { from.value = String(Math.round(studio.frame)); aim(); } }, "Use this frame")),
    h("div", { class: "dial-row" }, dial, h("div", {}, said,
      pick("Pushed on", [["chest", "Chest"], ["head", "Head"], ["pelvis", "Hips"], ["upperarm_l", "Left arm"], ["upperarm_r", "Right arm"], ["thigh_l", "Left leg"], ["thigh_r", "Right leg"]], "chest", (v) => { settings.part = v; aim(); }))),
    slider({ label: "Push", min: 0, max: 5, step: 0.1, value: settings.speed, show: (v) => (v ? `${v.toFixed(1)} m/s` : "None"), onmove: (v) => { settings.speed = v; aim(); } }),
    slider({ label: "Holds his pose", min: 0, max: 1, step: 0.01, value: settings.keepPose, show: (v) => (v === 0 ? "Limp" : percent(v)), onmove: (v) => { settings.keepPose = v; } }),
    slider({ label: "Body weight", min: 30, max: 150, step: 1, value: settings.kilograms, show: (v) => `${v} kg`, onmove: (v) => { settings.kilograms = v; } }),
    slider({ label: "Length of the fall", min: 1, max: 8, step: 0.5, value: settings.seconds, show: (v) => `${v} s`, onmove: (v) => { settings.seconds = v; } }),
    pick("Lands on", [["any", "However he falls"], ["back", "His back"], ["front", "His front"], ["side", "His side"]], "any", (v) => { settings.land = v; }),
    check("Keep playing the animation as he falls", settings.follow, (on) => { settings.follow = on; }, "His muscles aim for the animation instead of one still pose"),
    check("Get up afterwards", settings.rise, (on) => { settings.rise = on; }, "Works when he lands on his back"),
    go, verdict(studio, "Keep the fall", "Fall"));
  from.addEventListener("change", aim);
  studio.on("motion", () => { from.max = String(studio.motion.frames - 1); aim(); });
  panel.addEventListener("shown", aim);
  aim();
  return panel;
}

export function weightPanel(studio: Studio): HTMLElement {
  let now = NO_WEIGHT;
  let base: Motion | null = null;
  let timer = 0;
  let own = false;
  const run = () => void studio.attempt(() => {
    if (JSON.stringify(now) === JSON.stringify(NO_WEIGHT)) { base = null; own = true; studio.setPreview(null); own = false; return; }
    base ??= studio.baked();
    const m = giveWeight(studio.rig, base, now);
    own = true;
    studio.setPreview(m);
    own = false;
  });
  const set = (to: Partial<Weight>) => {
    now = { ...now, ...to };
    clearTimeout(timer);
    timer = window.setTimeout(run, 90);
  };
  const kilograms = slider({ label: "Body weight", min: 35, max: 150, step: 1, value: 75, show: (v) => `${v} kg`, title: "Heavier sinks lower through the hips and knees", onmove: (v) => set({ kilograms: v }) });
  const follow = slider({ label: "Follow-through", min: 0, max: 1, step: 0.01, value: 0, show: percent, title: "The upper body drags behind the hips and swings past", onmove: (v) => set({ follow: v }) });
  const smooth = slider({ label: "Smooth out jitter", min: 0, max: 1, step: 0.01, value: 0, show: percent, onmove: (v) => set({ smooth: v }) });
  const jumps = slider({ label: "Real jump arcs", min: 0, max: 1, step: 0.01, value: 0, show: percent, title: "The time in the air sets the height, as gravity would", onmove: (v) => set({ jumps: v }) });
  const pin = check("Stop planted feet from sliding", false, (on) => set({ pin: on }));
  const loop = check("Join the ends into a loop", false, (on) => set({ loop: on }));
  const still = check("Keep it on the spot", false, (on) => set({ still: on }), "Takes the travel over the floor out, as most games expect");
  const reset = () => {
    now = NO_WEIGHT;
    base = null;
    kilograms.value = 75;
    for (const s of [follow, smooth, jumps]) s.value = 0;
    for (const c of [pin, loop, still]) c.querySelector("input")!.checked = false;
  };
  studio.on("motion", () => { if (!own && !studio.preview) reset(); });
  return h("div", { class: "tool" }, h("h2", {}, "Give it weight"),
    h("p", { class: "hint" }, "Changes show on the character as you drag."),
    kilograms, follow, jumps, smooth, pin, loop, still, verdict(studio, "Keep the changes", "Physics"));
}
