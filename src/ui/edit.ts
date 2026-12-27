import { playAfter } from "../core/blend";
import type { Motion } from "../core/motion";
import { DIRECTIONS, exaggerate, type Look, LOOKS, type Part, type Posture, posture, retime, steer, UPRIGHT } from "../labs/shape";
import { check, h, percent, pick, slider } from "./dom";
import { verdict } from "./panels";
import type { Studio } from "./studio";

/** Runs a tool on what was on the stage when it was first touched, and shows the result as a preview. */
function previewing(studio: Studio, make: (base: Motion) => Motion | null, reset: () => void) {
  let base: Motion | null = null;
  let timer = 0;
  let own = false;
  const run = () => void studio.attempt(() => {
    base ??= studio.baked();
    own = true;
    try { studio.setPreview(make(base)); } finally { own = false; }
    if (!studio.preview) base = null;
  });
  studio.on("motion", () => { if (!own && !studio.preview) { base = null; reset(); } });
  return { base: () => base ?? studio.baked(), soon: () => { clearTimeout(timer); timer = window.setTimeout(run, 80); } };
}

const EVEN: Record<Part, number> = { arms: 1, back: 1, head: 1, legs: 1 };

export function shapePanel(studio: Studio): HTMLElement {
  const fresh = () => ({ from: 0, to: studio.motion.frames - 1, speed: 1, reverse: false, amounts: { ...EVEN }, posture: { ...UPRIGHT } as { -readonly [K in keyof Posture]: number }, direction: 0 });
  let now = fresh();
  const plain = () => JSON.stringify(now) === JSON.stringify({ ...fresh(), to: now.to }) && now.to === tool.base().frames - 1;
  const shaped = (base: Motion): Motion => {
    const { rig } = studio;
    let m = retime(rig, base, now);
    if (studio.body.fourLegged) return m;
    m = exaggerate(rig, m, now.amounts);
    if (Object.values(now.posture).some(Boolean)) m = posture(rig, m, now.posture);
    return m;
  };
  const tool = previewing(studio, (base) => (plain() ? null : steer(studio.rig, shaped(base), studio.body.fourLegged ? 0 : now.direction)), () => { now = fresh(); fill(); });
  const box = h("div", { class: "tool-part" });
  const degrees = (v: number) => `${v > 0 ? "+" : ""}${v}°`;
  const cm = (v: number) => `${v > 0 ? "+" : ""}${v} cm`;
  const wear = (look: Look) => { now = { ...now, speed: look.speed, amounts: { ...look.amounts }, posture: { ...look.posture } }; fill(); tool.soon(); };
  const fill = () => {
    const end = tool.base().frames - 1;
    const number = (label: string, key: "from" | "to") => {
      const input = h("input", { type: "number", min: "0", max: String(end), value: String(now[key]), onchange: () => { now[key] = Math.min(end, Math.max(0, Math.round(input.valueAsNumber || 0))); tool.soon(); } });
      return h("label", { class: "pick" }, h("span", {}, label), input);
    };
    const amount = (label: string, part: Part) => slider({ label, min: 0, max: 2, step: 0.01, value: now.amounts[part], show: percent, onmove: (v) => { now.amounts[part] = v; tool.soon(); } });
    const hold = (label: string, key: keyof Posture, min: number, max: number, show: (v: number) => string) => slider({ label, min, max, step: 1, value: now.posture[key], show, onmove: (v) => { now.posture[key] = v; tool.soon(); } });
    box.replaceChildren(
      h("h2", {}, "Timing"),
      h("div", { class: "inline" }, number("First frame", "from"), number("Last frame", "to")),
      slider({ label: "Speed", min: 0.25, max: 3, step: 0.01, value: now.speed, show: percent, onmove: (v) => { now.speed = v; tool.soon(); } }),
      check("Play it backward", now.reverse, (on) => { now.reverse = on; tool.soon(); }));
    if (studio.body.fourLegged) return;
    box.append(
      h("h2", {}, "Manner"),
      h("div", { class: "buttons" }, Object.values(LOOKS).map((l) => h("button", { onclick: () => wear(l) }, l.name))),
      h("h2", {}, "How much each part moves"),
      amount("Arms", "arms"), amount("Back", "back"), amount("Head", "head"), amount("Legs", "legs"),
      h("h2", {}, "How he holds himself"),
      hold("Leans forward", "lean", -30, 45, degrees), hold("Head down", "head", -40, 45, degrees), hold("Arms out", "arms", -20, 60, degrees),
      hold("Crouches", "crouch", 0, 35, cm), hold("Feet apart", "feet", -10, 40, cm),
      h("h2", {}, "Direction"),
      pick("Goes", DIRECTIONS.map(([d, name]) => [String(d), name[0]!.toUpperCase() + name.slice(1)] as const), String(now.direction), (v) => { now.direction = Number(v); tool.soon(); }),
      h("p", { class: "hint" }, "For a walk or run that goes forward. The chest keeps facing ahead."),
      h("div", { class: "buttons" }, h("button", { onclick: () => void studio.attempt(async () => {
        const base = shaped(tool.base());
        const name = base.name.replace(/ (forward|loop)$/i, "");
        for (const [n, [d, way]] of [...DIRECTIONS].reverse().entries())
          await studio.store.put("motions", { id: crypto.randomUUID(), savedAt: Date.now() + n, motion: { ...steer(studio.rig, base, d), name: `${name} ${way}` }, bones: studio.rig.bones });
        await studio.loadSaved();
        studio.say(`Saved ${name} in all eight directions to My animations.`);
      }) }, "Save all eight directions")));
  };
  studio.on("character", () => { now = fresh(); fill(); });
  fill();
  return h("div", { class: "tool" }, box, verdict(studio, "Keep the changes", "Reshape"));
}

export function joinPanel(studio: Studio): HTMLElement {
  interface Step { motion: Motion; over: number; times: number }
  let steps: Step[] = [];
  let own = false;
  const list = h("ol", { class: "layers" });
  const whole = (): Motion | null => {
    let made: Motion | null = null;
    for (const s of steps)
      for (let n = 0; n < s.times; n++) made = made ? playAfter(studio.rig, made, s.motion, n ? 0 : s.over) : { ...s.motion, loop: false };
    return made && { ...made, name: steps.length > 1 ? `${steps[0]!.motion.name} to ${steps.at(-1)!.motion.name.toLowerCase()}` : made.name };
  };
  const play = () => void studio.attempt(() => {
    own = true;
    try { studio.setPreview(steps.length ? whole() : null); } finally { own = false; }
  });
  let timer = 0;
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(play, 80); };
  const add = (motion: Motion) => { steps.push({ motion, over: 8, times: 1 }); show(); play(); };
  const show = () => {
    list.replaceChildren(...steps.map((s, i) => h("li", {},
      h("div", { class: "row" }, h("span", {}, s.motion.name), h("small", {}, `${((s.motion.frames - 1) / s.motion.fps).toFixed(1)} s`)),
      i > 0 && slider({ label: "Blends in over", min: 0, max: Math.min(30, s.motion.frames - 1), step: 1, value: s.over, show: (v) => `${v} frames`, onmove: (v) => { s.over = v; soon(); } }),
      slider({ label: "Plays", min: 1, max: 10, step: 1, value: s.times, show: (v) => (v === 1 ? "once" : `${v} times`), onmove: (v) => { s.times = v; soon(); } }),
      h("div", { class: "buttons" },
        h("button", { class: "quiet-button", disabled: i === 0, onclick: () => { steps.splice(i - 1, 0, ...steps.splice(i, 1)); show(); play(); } }, "Earlier"),
        h("button", { class: "quiet-button", disabled: i === steps.length - 1, onclick: () => { steps.splice(i + 1, 0, ...steps.splice(i, 1)); show(); play(); } }, "Later"),
        h("button", { class: "quiet-button", onclick: () => { steps.splice(i, 1); show(); play(); } }, "Remove")))));
    if (!steps.length) list.append(h("li", { class: "hint" }, "Nothing here yet. Add what is on the stage, then more after it."));
  };
  const menu = h("select", { "aria-label": "Add from the library", onchange: () => { const id = menu.value; menu.value = ""; if (id) void studio.attempt(() => add(studio.libraryMotion(id))); } },
    h("option", { value: "" }, "Add from the library"), ...studio.library.index.clips.map((c) => h("option", { value: c.id }, c.name)));
  const mine = h("select", { "aria-label": "Add from My animations", onchange: () => { const s = studio.saved.find((x) => x.id === mine.value); mine.value = ""; if (s) void studio.attempt(() => add(studio.savedMotion(s))); } });
  const fillMine = () => { mine.replaceChildren(h("option", { value: "" }, "Add from My animations"), ...studio.saved.map((s) => h("option", { value: s.id }, s.motion.name))); mine.hidden = !studio.saved.length; };
  studio.on("saved", fillMine);
  studio.on("character", () => { steps = []; show(); });
  studio.on("motion", () => { if (!own && !studio.preview && panel.isConnected && steps.length > 1 && studio.motion.name === whole()?.name) { steps = []; show(); } });
  fillMine();
  const panel = h("div", { class: "tool" }, h("h2", {}, "Play one after another"),
    h("p", { class: "hint" }, "Each one starts where the last one ends, facing the same way."), list,
    h("div", { class: "tool-part" }, h("button", { onclick: () => void studio.attempt(() => { studio.setPreview(null); add(studio.baked()); }) }, "Add what is on the stage"), menu, mine),
    verdict(studio, "Keep the joined animation", "Join"));
  panel.addEventListener("shown", () => { if (steps.length) play(); });
  show();
  return panel;
}
