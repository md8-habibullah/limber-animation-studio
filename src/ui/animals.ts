import { exportGlb } from "../core/export";
import { readRig } from "../core/rig";
import { type AnimalShape, ANIMALS, buildAnimal, GAITS, type GaitId, gaitMotion, type GaitSettings, NATURAL } from "../labs/animals";
import { askName, check, h, percent, pick, slider } from "./dom";
import { verdict } from "./panels";
import { portraitOf } from "./portrait";
import type { Character, Studio } from "./studio";

type Build = { [K in keyof AnimalShape as AnimalShape[K] extends number ? K : never]: string };

/** The measurements that can be changed, in the order they are shown. */
const BUILD: readonly (readonly [string, readonly (keyof Build)[]])[] = [
  ["Size", ["hip", "shoulder", "length", "chest", "belly", "rump", "neck", "head", "ears", "tail", "tailThick", "leg"]],
  ["Leg length", ["hip", "shoulder"]],
  ["Body length", ["length"]],
  ["Body depth", ["chest", "belly", "rump"]],
  ["Belly", ["belly"]],
  ["Neck", ["neck"]],
  ["Head", ["head"]],
  ["Ears", ["ears"]],
  ["Tail", ["tail"]],
  ["Leg thickness", ["leg"]],
];

export function animalPanel(studio: Studio): HTMLElement {
  let kind = "horse";
  let sizes = BUILD.map(() => 1);
  let coat = ANIMALS.horse!.coat;
  let set: GaitSettings = NATURAL;
  let shape: AnimalShape = ANIMALS.horse!;
  let mine: Character | null = null;
  let timer = 0;

  const speed = h("p", { class: "hint" });
  const gaits = h("div", { class: "tool-part" });
  const build = h("div", { class: "tool-part" });
  const onStage = () => mine !== null && studio.character === mine;

  const move = () => {
    if (!onStage()) return;
    const made = gaitMotion(studio.rig, shape, set);
    const at = studio.last ? studio.frame / studio.last : 0;
    studio.setPreview(made.motion);
    studio.seek(at * studio.last);
    speed.textContent = made.speed ? `${made.speed.toFixed(1)} m/s, ${(made.speed * 3.6).toFixed(0)} km/h. ${set.travel ? "" : "Move it at this speed in a game and the feet will not slide."}` : "";
  };
  const bring = () => {
    const playing = studio.playing || !onStage();
    const next = { ...ANIMALS[kind]!, coat };
    BUILD.forEach(([, keys], i) => { for (const k of keys) next[k] *= sizes[i]!; });
    shape = next;
    const model = buildAnimal(shape);
    mine = { id: `animal-${kind}`, name: shape.name, model, source: readRig(model), shape };
    studio.wear(mine, undefined, `Bring in a ${shape.name.toLowerCase()}`, `animal ${kind}`);
    move();
    studio.setPlaying(playing);
    show();
  };
  const soon = (job: () => void) => { clearTimeout(timer); timer = window.setTimeout(() => void studio.attempt(job), 60); };
  const tune = (to: Partial<GaitSettings>) => { set = { ...set, ...to }; soon(move); };
  const share = (label: string, key: "stride" | "tempo" | "lift" | "bounce" | "sway", min: number, max: number, title?: string) =>
    slider({ label, min, max, step: 0.01, value: set[key], show: percent, title, onmove: (v) => tune({ [key]: v }) });
  const degrees = (label: string, key: "head" | "tail", min: number, max: number) =>
    slider({ label, min, max, step: 1, value: set[key], show: (v) => `${v > 0 ? "+" : ""}${v}°`, onmove: (v) => tune({ [key]: v }) });

  const show = () => {
    const ready = onStage();
    go.textContent = ready ? "Start over with its natural build" : `Bring in a ${ANIMALS[kind]!.name.toLowerCase()}`;
    go.classList.toggle("primary", !ready);
    gaits.hidden = build.hidden = !ready;
  };
  const fill = () => {
    gaits.replaceChildren(
      h("div", { class: "tabs wrap", role: "group", "aria-label": "Gait" }, (Object.keys(GAITS) as GaitId[]).map((g) =>
        h("button", { "aria-selected": String(g === set.gait), onclick: () => { set = { ...set, gait: g }; fill(); void studio.attempt(move); } }, GAITS[g].name))),
      speed,
      share("Stride length", "stride", 0.4, 1.4, "Stops growing where the legs can reach no further"),
      share("Tempo", "tempo", 0.5, 1.6),
      share("Height of the step", "lift", 0.2, 2.5),
      share("Bounce", "bounce", 0, 2),
      share("Sway", "sway", 0, 2.5),
      slider({ label: "Creep", min: 0, max: 1, step: 0.01, value: set.crouch, show: percent, title: "Lowers the body and head, as if stalking", onmove: (v) => tune({ crouch: v }) }),
      degrees("Head", "head", -45, 30), degrees("Tail", "tail", -40, 70),
      slider({ label: "Strides in the clip", min: 1, max: 8, step: 1, value: set.strides, onmove: (v) => tune({ strides: v }) }),
      check("Move forward over the floor", set.travel, (travel) => tune({ travel }), "Off: it moves on the spot, as games expect"),
      h("div", { class: "buttons" }, h("button", { onclick: () => { set = { ...NATURAL, gait: set.gait }; fill(); void studio.attempt(move); } }, "Back to natural")),
      verdict(studio, "Keep this gait", "Animal gait"));
    const color = h("input", { type: "color", value: coat, onchange: () => { coat = color.value; void studio.attempt(bring); } });
    build.replaceChildren(h("details", {}, h("summary", {}, "Change its build"), h("div", { class: "tool-part" },
      ...BUILD.map(([label], i) => slider({ label, min: 0.5, max: i ? 1.8 : 2.5, step: 0.01, value: sizes[i]!, show: percent, onmove: (v) => { sizes[i] = v; soon(bring); } })),
      h("label", { class: "check" }, color, "Coat"))),
      h("div", { class: "buttons" }, h("button", { onclick: () => void studio.attempt(async () => {
        const name = await askName("Name for this animal", shape.name);
        if (!name) return;
        const { model, source } = mine!;
        const picture = await portraitOf(buildAnimal(shape));
        await studio.store.put("characters", { id: crypto.randomUUID(), savedAt: Date.now(), name, path: `${name}.glb`, ...(picture && { picture }), file: new Blob([(await exportGlb(model, source, [], { mesh: true })) as BlobPart]) });
        studio.emit("cast");
        studio.say(`Saved ${name} to the characters.`);
      }) }, "Save to my characters")));
  };
  const go = h("button", { onclick: () => void studio.attempt(() => { sizes = BUILD.map(() => 1); coat = ANIMALS[kind]!.coat; bring(); fill(); }) });
  const panel = h("div", { class: "tool" }, h("h2", {}, "Four-legged animals"),
    pick("Animal", Object.entries(ANIMALS).map(([id, a]) => [id, a.name] as const), kind, (v) => {
      kind = v;
      if (onStage()) go.click();
      else show();
    }), go, gaits, build);
  studio.on("character", show);
  panel.addEventListener("shown", () => { show(); if (onStage()) void studio.attempt(move); });
  fill();
  show();
  return panel;
}
