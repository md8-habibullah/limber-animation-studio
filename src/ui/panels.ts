import { Euler, Quaternion, Vector3 } from "three";
import { standing } from "../core/blend";
import { flatten, type Layer, newLayer } from "../core/layers";
import { mirrorPose } from "../core/mirror";
import { type Motion, motionFromClip } from "../core/motion";
import { Pose } from "../core/pose";
import { closeLoop, fitJumps, followThrough, pinFeet, setWeight, smoothTurns } from "../labs/physics";
import { getUp, lyingOn, simulateFall } from "../labs/ragdoll";
import { characterFrom, characters } from "./characters";
import { check, h, percent, pick, slider } from "./dom";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";
import { has, modelIn, NeedsSkeleton, type ReadModel, readModelFile } from "../core/import";
import type { SavedCharacter } from "../core/store";
import { rigCharacter } from "./rigger";

const DEG = 180 / Math.PI;

export function fileButton(label: string, accept: string, onfile: (file: File) => void): HTMLElement {
  const input = h("input", { type: "file", accept, class: "hidden-input", onchange: () => {
    const file = input.files?.[0];
    if (file) onfile(file);
    input.value = "";
  } });
  return h("label", { class: "button" }, label, input);
}

export function libraryPanel(studio: Studio): HTMLElement {
  let mine = false;
  let category = "All";
  let current = "";
  const search = h("input", { type: "search", placeholder: "Search animations", "aria-label": "Search animations", oninput: () => list() });
  const names = ["All", ...new Set(studio.library.index.clips.map((c) => c.category))];
  const filter = pick("Show", names.map((n) => [n, n] as const), "All", (v) => { category = v; list(); });
  const rows = h("ul", { class: "rows" });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const cast = h("div", { class: "cast" });

  const list = () => {
    tabs.replaceChildren(...([["Library", false], ["My animations", true]] as const).map(([name, on]) =>
      h("button", { role: "tab", "aria-selected": String(mine === on), onclick: () => { mine = on; list(); } }, name)));
    filter.hidden = mine;
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (name: string) => words.every((w) => name.toLowerCase().includes(w));
    if (mine) {
      const own = studio.saved.filter((s) => fits(s.motion.name));
      rows.replaceChildren(...own.map((s) => h("li", {},
        h("button", { class: "row", "aria-pressed": String(current === s.id), onclick: () => { current = s.id; void studio.attempt(() => studio.openSaved(s)); list(); } },
          h("span", {}, s.motion.name), h("small", {}, `${s.motion.frames} frames`)),
        h("button", { class: "quiet-button", "aria-label": `Delete ${s.motion.name}`, title: "Delete from this browser", onclick: () => {
          if (confirm(`Delete "${s.motion.name}" from this browser? This cannot be undone.`)) void studio.attempt(() => studio.forget(s));
        } }, "Delete"))));
      if (!own.length) rows.append(h("li", { class: "empty" }, studio.saved.length ? "No animation of yours has that name." : "Nothing saved yet. Use Save in the top bar to keep what is on the stage."));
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

  const wearRigged = async (made: SavedCharacter | null) => {
    if (!made) return;
    await studio.store.put("characters", made);
    studio.wear(characterFrom(made.id, await readModelFile(made.file, made.name)));
    await people();
    studio.say("It has a skeleton now. Play an animation to see how it moves, or use Move its joints to try again.");
  };
  const people = async () => {
    const [all, own] = await Promise.all([characters(studio.store), studio.store.all("characters")]);
    const again = own.find((c) => c.id === studio.character.id && c.rigged);
    cast.replaceChildren(
      pick("Character", [...(all.some((c) => c.id === studio.character.id) ? [] : [[studio.character.id, studio.character.name] as const]), ...all.map((c) => [c.id, c.name] as const)], studio.character.id, (id) =>
        void studio.attempt(async () => studio.wear(await all.find((c) => c.id === id)!.load()))),
      h("div", { class: "buttons" },
        fileButton("Import character", ".glb,.fbx,.obj", (file) => void studio.attempt(async () => {
          let read: ReadModel;
          try {
            read = await readModelFile(file, file.name);
          } catch (error) {
            if (!(error instanceof NeedsSkeleton) || !has(error.model, "isMesh")) throw error;
            const why = has(error.model, "isBone") ? "Some parts of this model's skeleton could not be found, so it gets a new one." : "This model has no skeleton yet.";
            await wearRigged(await rigCharacter(studio, { name: file.name, file, model: error.model, why }));
            return;
          }
          if (!read.hasMesh) throw new Error(`"${file.name}" has a skeleton but no body to show. Use Import animation for it.`);
          const id = crypto.randomUUID();
          await studio.store.put("characters", { id, savedAt: Date.now(), name: file.name, file });
          studio.wear(characterFrom(id, read));
          await people();
        })),
        again && h("button", { onclick: () => void studio.attempt(async () => {
          const { name, file } = again.rigged!;
          await wearRigged(await rigCharacter(studio, { name, file, model: await modelIn(file, name), why: "The dots are where you put them last." }, again));
        }) }, "Move its joints"),
        fileButton("Import animation", ".glb,.fbx", (file) => void studio.attempt(async () => {
          const read = await readModelFile(file, file.name);
          if (!read.clips.length) throw new Error(`"${file.name}" has no animation in it.`);
          for (const [n, clip] of read.clips.entries()) {
            const motion: Motion = { ...motionFromClip(clip, read.source), name: read.clips.length > 1 ? clip.name || `${read.name} ${n + 1}` : read.name };
            await studio.store.put("motions", { id: crypto.randomUUID(), savedAt: Date.now() - n, motion, bones: read.source.rig.bones });
          }
          await studio.loadSaved();
          mine = true;
          studio.openSaved(studio.saved[0]!);
          list();
          studio.say(`Added ${read.clips.length === 1 ? "1 animation" : `${read.clips.length} animations`} to My animations.`);
        }))));
  };
  studio.on("saved", list);
  studio.on(["character", "cast"], () => void people());
  list();
  void people();
  return h("aside", { class: "panel library", "aria-label": "Library" }, tabs, h("div", { class: "filters" }, search, filter), rows, cast);
}

const keyCount = (l: Layer) => {
  const n = [...l.rot.values(), ...l.pos.values()].reduce((sum, k) => sum + k.length, 0);
  return n === 1 ? "1 key" : `${n} keys`;
};

/** The keep-or-discard buttons every tool with a preview ends in. */
export function verdict(studio: Studio, keep: string, label: string): HTMLElement {
  const el = h("div", { class: "buttons verdict" },
    h("button", { class: "primary", onclick: () => { const m = studio.preview; if (m) studio.open(m, label); } }, keep),
    h("button", { onclick: () => studio.setPreview(null) }, "Discard"));
  const show = () => { el.hidden = !studio.preview; };
  studio.on("motion", show);
  show();
  return el;
}

export function posePanel(studio: Studio, view: Viewport): HTMLElement {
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
  const showModes = () => modes.replaceChildren(...([["Turn", "rotate", "Turn joints (E)"], ["Move", "translate", "Move hands, feet, hips and the whole body (W)"]] as const).map(([name, mode, tip]) =>
    h("button", { title: tip, "aria-selected": String(view.moving === (mode === "translate")), onclick: () => { view.setMode(mode); showModes(); } }, name)));
  addEventListener("limber-mode", showModes);

  let copied: Float32Array | null = null;
  let copiedFrom: unknown = null;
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

  const panel = h("div", { class: "tool" }, title, numbers, modes,
    check("Show finger joints", view.fingers, (on) => { view.fingers = on; view.redraw(); }),
    h("div", { class: "buttons" },
      h("button", { onclick: () => { copied = studio.poseAt(Math.round(studio.frame), new Pose(studio.rig)).rot.slice(); copiedFrom = studio.rig; studio.say("Copied the pose on this frame."); } }, "Copy pose"),
      h("button", { onclick: () => paste(false) }, "Paste"),
      h("button", { onclick: () => paste(true) }, "Paste flipped")),
    h("h2", {}, "Layers"), layers,
    h("div", { class: "buttons" },
      h("button", { onclick: () => studio.setLayers("Add layer", [...studio.layers, newLayer(`Layer ${studio.layers.length + 1}`)], studio.layers.length) }, "Add layer"),
      h("button", { title: "Folds every layer into the animation", onclick: () => studio.open(flatten(studio.rig, studio.motion, studio.layers), "Merge layers") }, "Merge all")));

  const refresh = () => {
    const bone = studio.selected;
    title.textContent = bone < 0 ? "Pick a joint to pose" : studio.rig.bones[bone]!.name;
    numbers.hidden = bone < 0;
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
  const settings = { angle: 0, speed: 1.6, part: "chest", keepPose: 0.15, follow: false, rise: true, seconds: 3, kilograms: 75 };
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
      let fall = await simulateFall(studio.rig, base, {
        from: start(), length: Math.round(settings.seconds * base.fps), keepPose: settings.keepPose, follow: settings.follow, kilograms: settings.kilograms,
        push: { part: settings.part, direction: world(pose), speed: settings.speed },
      });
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
  const none = { kilograms: 75, follow: 0, smooth: 0, jumps: 0, pin: false, loop: false };
  let now = { ...none };
  let base: Motion | null = null;
  let timer = 0;
  let own = false;
  const run = () => void studio.attempt(() => {
    if (JSON.stringify(now) === JSON.stringify(none)) { base = null; own = true; studio.setPreview(null); own = false; return; }
    if (!base) { base = studio.baked(); }
    const { rig } = studio;
    let m = now.smooth ? smoothTurns(base, now.smooth) : base;
    if (now.kilograms !== 75) m = setWeight(rig, m, now.kilograms);
    if (now.jumps) m = fitJumps(rig, m, now.jumps);
    if (now.follow) m = followThrough(rig, m, now.follow);
    if (now.pin) m = pinFeet(rig, m);
    if (now.loop) m = closeLoop(rig, m);
    own = true;
    studio.setPreview(m);
    own = false;
  });
  const set = (to: Partial<typeof none>) => {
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
  const reset = () => {
    now = { ...none };
    base = null;
    kilograms.value = 75;
    for (const s of [follow, smooth, jumps]) s.value = 0;
    for (const c of [pin, loop]) c.querySelector("input")!.checked = false;
  };
  studio.on("motion", () => { if (!own && !studio.preview) reset(); });
  return h("div", { class: "tool" }, h("h2", {}, "Give it weight"),
    h("p", { class: "hint" }, "Changes show on the character as you drag."),
    kilograms, follow, jumps, smooth, pin, loop, verdict(studio, "Keep the changes", "Physics"));
}
