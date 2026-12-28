import { Euler, Quaternion, Vector3 } from "three";
import { standing } from "../core/blend";
import { flatten, type Layer, newLayer } from "../core/layers";
import { countKeys } from "../core/between";
import { mirrorPose } from "../core/mirror";
import type { Side } from "../core/humanoid";
import { type Motion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import { giveWeight, NO_WEIGHT, type Weight } from "../labs/recipes";
import { fallOnto, getUp, type Landing, lyingOn, simulateFall } from "../labs/ragdoll";
import { type HandShape, handShape } from "../labs/weapons";
import type { Desk } from "./desk";
import { breathe, check, h, percent, pick, slider } from "./dom";
import { tip } from "./keys";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

const DEG = 180 / Math.PI;

const keyCount = (l: Layer) => {
  const n = countKeys(l);
  return n === 1 ? "1 key" : `${n} keys`;
};

/** The keep-or-discard buttons every tool with a preview ends in. Keeping needs a name for the step, or a way of its own. */
export function verdict(studio: Studio, keep: string, as: string | (() => void)): HTMLElement {
  const el = h("div", { class: "buttons verdict" },
    h("button", { class: "primary", onclick: () => void studio.attempt(() => { const m = studio.preview; if (!m) return; if (typeof as === "string") { studio.open(m, as); studio.say("It is on the stage now. Save, at the top, keeps it in My animations."); } else as(); }) }, keep),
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

  let copied: Pose | null = null;
  /** Where the animation itself has the hips on a frame. A pose is copied from there, so pasting it leaves him where he walks. */
  const walked = (frame: number) => sampleMotion({ ...studio.motion, loop: false }, frame, new Pose(studio.rig)).getWorldPos(studio.body.need("pelvis")).setY(0);
  const shifted = (pose: Pose, by: Vector3) => { const hips = studio.body.need("pelvis"); pose.setWorldPos(hips, pose.getWorldPos(hips).add(by)); return pose.update(); };
  const copy = () => { const frame = Math.round(studio.frame); copied = shifted(studio.poseAt(frame, new Pose(studio.rig)), walked(frame).negate()); studio.say("Copied the pose on this frame."); };
  const paste = (flip: boolean) => void studio.attempt(() => {
    if (!copied || copied.rig !== studio.rig) throw new Error("Copy a pose from this character first.");
    let pose = new Pose(studio.rig);
    pose.pos.set(copied.pos);
    pose.rot.set(copied.rot);
    pose.face.set(copied.face);
    pose.update();
    if (flip) pose = mirrorPose(studio.rig, pose).update();
    studio.keyPose(flip ? "Paste flipped" : "Paste pose", shifted(pose, walked(Math.round(studio.frame))), undefined, true);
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
    h("div", { class: "buttons" }, h("button", { title: tip("new_animation"), onclick: () => desk.press("new_animation") }, "New animation"), h("button", { title: tip("save_pose", "Keeps this pose in the library, for any character"), onclick: () => desk.press("save_pose") }, "Keep pose")),
    h("div", { class: "buttons" },
      h("button", { title: tip("copy_pose"), onclick: copy }, "Copy pose"),
      h("button", { title: tip("paste_pose"), onclick: () => paste(false) }, "Paste"),
      h("button", { title: tip("paste_flipped"), onclick: () => paste(true) }, "Paste flipped")),
    h("h2", {}, "Layers"), layers,
    h("div", { class: "buttons expert" },
      h("button", { onclick: addLayer }, "Add layer"),
      h("button", { title: "Folds every layer into the animation", onclick: merge }, "Merge all")));
  for (const [name, run] of [["copy_pose", copy], ["paste_pose", () => paste(false)], ["paste_flipped", () => paste(true)], ["add_layer", addLayer], ["merge_layers", merge]] as const) desk.byHand.set(name, run);

  const refresh = () => {
    const bone = studio.selected;
    title.textContent = bone < 0 ? "Pick a joint to pose" : studio.body.nameOf(bone);
    title.title = bone < 0 ? "" : `Its name in the file is ${studio.rig.bones[bone]!.name}`;
    numbers.hidden = bone < 0;
    hand.hidden = !handPicked();
    if (bone < 0 || studio.playing) return;
    const pose = studio.poseAt(studio.frame, new Pose(studio.rig));
    const turn = new Euler().setFromQuaternion(restOf(bone).invert().multiply(new Quaternion().fromArray(pose.rot, bone * 4)));
    [turn.x, turn.y, turn.z].forEach((v, k) => { if (document.activeElement !== turns[k]) turns[k]!.value = (v * DEG).toFixed(1); });
  };
  studio.on(["selection", "frame", "motion", "play"], refresh);
  studio.on("motion", showLayers);
  studio.on("settings", showModes);
  showModes();
  showLayers();
  refresh();
  return panel;
}

export function fallPanel(studio: Studio, view: Viewport): HTMLElement {
  const settings = { angle: 0, speed: 1.6, part: "chest", keepPose: 0.15, follow: false, rise: true, seconds: 3, kilograms: 75, land: "any" as Landing | "any" };
  const from = h("input", { type: "number", min: "0", value: "0", "aria-label": "Frame it goes limp on" });
  const local = () => new Vector3(-Math.sin(settings.angle), 0, -Math.cos(settings.angle));
  const start = () => Math.min(Math.max(Math.round(from.valueAsNumber || 0), 0), studio.motion.frames - 1);

  // Seen from above: he stands in the middle facing down the page, and the push comes in from the rim.
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "-50 -50 100 100");
  svg.innerHTML = `<circle r="46" class="rim"/><ellipse rx="15" ry="7" class="man"/><circle r="6.5" class="man"/><path d="M-3 6L0 11L3 6Z" class="man"/><g class="shove"><path d="M0 42V20" /><path d="M-5 24L0 16L5 24Z" class="tip"/><circle cy="42" r="5" class="tip"/></g>`;
  const dial = h("div", { class: "dial", tabIndex: 0, role: "slider", "aria-label": "Side the push comes from", "aria-valuemin": "0", "aria-valuemax": "359" });
  dial.append(svg);
  const side = () => ["its front", "its front left", "its left", "its back left", "its back", "its back right", "its right", "its front right"][Math.round(((settings.angle * DEG + 360) % 360) / 45) % 8]!;
  const said = h("p", { class: "hint" });
  const aim = () => {
    svg.querySelector(".shove")!.setAttribute("transform", `rotate(${-settings.angle * DEG})`);
    dial.setAttribute("aria-valuenow", String(Math.round((settings.angle * DEG + 360) % 360)));
    dial.setAttribute("aria-valuetext", `From ${side()}`);
    said.textContent = settings.speed ? `Pushed from ${side()}.` : "No push. It drops as it was moving.";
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
    const was = studio.now;
    try {
      const base = studio.baked();
      const pose = studio.poseAt(start(), new Pose(studio.rig));
      const how = {
        from: start(), length: Math.round(settings.seconds * base.fps), keepPose: settings.keepPose, follow: settings.follow, kilograms: settings.kilograms,
        push: { part: settings.part, direction: world(pose), speed: settings.speed },
      };
      const onto = settings.land === "any" ? null : await fallOnto(studio.rig, base, how, settings.land, breathe);
      if (settings.land !== "any" && !onto) throw new Error(`No push close to this one makes it land on its ${settings.land}. Try another frame, side or part of the body.`);
      let fall = onto?.motion ?? await simulateFall(studio.rig, base, how);
      // Whoever went on to something else meanwhile does not want it there.
      if (!go.isConnected || studio.now !== was) return;
      const landed = lyingOn(studio.rig, fall);
      if (settings.rise && landed === "back") fall = getUp(studio.rig, fall, studio.libraryMotion("LayToIdle"));
      if (settings.rise && landed !== "back") studio.say(`It landed on its ${landed}. The get-up animation starts from the back, so it was left off.`);
      studio.setPreview(fall);
      studio.seek(Math.max(0, start() - 10));
      studio.setPlaying(true);
    } finally {
      go.disabled = false;
      go.textContent = "Make it fall";
    }
  }) }, "Make it fall");

  const panel = h("div", { class: "tool" }, h("h2", {}, "Push it over"),
    h("div", { class: "inline" }, h("label", { class: "pick" }, h("span", {}, "From frame"), from),
      h("button", { onclick: () => { from.value = String(Math.round(studio.frame)); aim(); } }, "Use this frame")),
    h("div", { class: "dial-row" }, dial, h("div", {}, said,
      pick("Pushed on", [["chest", "Chest"], ["head", "Head"], ["pelvis", "Hips"], ["upperarm_l", "Left arm"], ["upperarm_r", "Right arm"], ["thigh_l", "Left leg"], ["thigh_r", "Right leg"]], "chest", (v) => { settings.part = v; aim(); }))),
    slider({ label: "Push", min: 0, max: 5, step: 0.1, value: settings.speed, show: (v) => (v ? `${v.toFixed(1)} m/s` : "None"), onmove: (v) => { settings.speed = v; aim(); } }),
    slider({ label: "Holds its pose", min: 0, max: 1, step: 0.01, value: settings.keepPose, show: (v) => (v === 0 ? "Limp" : percent(v)), onmove: (v) => { settings.keepPose = v; } }),
    slider({ label: "Body weight", min: 30, max: 150, step: 1, value: settings.kilograms, show: (v) => `${v} kg`, onmove: (v) => { settings.kilograms = v; } }),
    slider({ label: "Length of the fall", min: 1, max: 8, step: 0.5, value: settings.seconds, show: (v) => `${v} s`, onmove: (v) => { settings.seconds = v; } }),
    pick("Lands on", [["any", "However it falls"], ["back", "Its back"], ["front", "Its front"], ["side", "Its side"]], "any", (v) => { settings.land = v; }),
    check("Keep playing the animation as it falls", settings.follow, (on) => { settings.follow = on; }, "Its muscles aim for the animation instead of one still pose"),
    check("Get up afterwards", settings.rise, (on) => { settings.rise = on; }, "Works when it lands on its back"),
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
