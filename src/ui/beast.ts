import { type Group, Mesh, Vector3 } from "three";
import { exportGlb } from "../core/export";
import type { Motion } from "../core/motion";
import { readRig, type Rig } from "../core/rig";
import type { BeastKept, SavedCharacter } from "../core/store";
import { type AnimalShape, GAITS, type GaitId, gaitMotion, NATURAL } from "../labs/animals";
import { BEAST_JOINTS, type Beast, findBeast, giveBeastSkeleton, type Spots, standBeast } from "../labs/beast";
import type { Marks, Place } from "../labs/joints";
import { type Skin, skinsOf, solidOf, type Stand, type Surface, surfaceOf } from "../labs/skins";
import type { Solid } from "../labs/solid";
import { BodyView } from "./bodyview";
import { fileOf, shownName } from "./characters";
import { breathe, check, freeKeys, h, percent, slider } from "./dom";
import { portraitOf } from "./portrait";
import { otherSide, type Unrigged } from "./skeleton";

const NAMES: Record<string, string> = {
  pelvis: "Hips", spine_01: "Lower back", spine_02: "Middle back", spine_03: "Upper back", neck_01: "Bottom of the neck", neck_02: "Middle of the neck", head: "Top of the neck",
  tail_01: "Where the tail begins", tail_02: "Tail", tail_03: "Tail", tail_04: "End of the tail", thigh: "Hip", calf: "Knee of the hind leg", foot: "Heel of the hind leg", ball: "Hind paw",
  clavicle: "Shoulder blade", upperarm: "Shoulder", lowerarm: "Elbow", hand: "Wrist of the front leg", paw: "Front paw",
};
const nameOf = (id: string) => { const [, part, side] = /^(.+?)(?:_([lr]))?$/.exec(id)!; return (NAMES[id] ?? NAMES[part!] ?? id) + (side ? `, its ${side === "l" ? "left" : "right"}` : ""); };
/** Joints of a model that is made larger or smaller. */
const scaled = (at: Spots, by: number) => new Map([...at].map(([n, p]) => [n, p.clone().multiplyScalar(by)] as const));
const keptAt = (at: Spots): BeastKept["at"] => Object.fromEntries(BEAST_JOINTS.map((n) => [n, at.get(n)!.toArray() as Place]));
const LINES = [["tail_04", "tail_03", "tail_02", "tail_01", "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "neck_02", "head"],
  ...["l", "r"].flatMap((s) => [["pelvis", "thigh", "calf", "foot", "ball"], ["spine_03", "clavicle", "upperarm", "lowerarm", "hand", "paw"]].map(([from, ...rest]) => [from!, ...rest.map((n) => `${n}_${s}`)]))];

/** Walk, trot and gallop for an animal that was given a skeleton here. */
export const gaitsFor = (rig: Rig, shape: AnimalShape, name: string): Motion[] =>
  (["walk", "trot", "gallop"] as const satisfies readonly GaitId[]).map((gait) => ({ ...gaitMotion(rig, shape, { ...NATURAL, gait }).motion, name: `${name} ${GAITS[gait].name.toLowerCase()}` }));

interface Standing { readonly stand: Stand; readonly skins: readonly Skin[]; readonly skin: Surface; readonly solid: Solid; readonly found: Beast }
/** Stands the model up and finds its joints. Joints from an earlier time stay where they were put. */
function look(what: Unrigged, stand: Stand, kept?: BeastKept): Standing {
  const skins = skinsOf(what.model, stand);
  const solid = solidOf(skins, stand.height, 90);
  const found = findBeast(solid, what.name);
  return { stand, skins, skin: surfaceOf(skins), solid, found: kept ? { ...found, at: new Map([["root", new Vector3()], ...Object.entries(kept.at).map(([n, p]) => [n, new Vector3(...p)] as const)]) } : found };
}
async function keep(model: Group, what: Unrigged, { stand, found }: Standing, before?: SavedCharacter): Promise<SavedCharacter> {
  const picture = await portraitOf(model);
  const name = before ? shownName(before) : what.name;
  const beast: BeastKept = { at: keptAt(found.at), shape: { ...found.shape, name } };
  return {
    id: before?.id ?? crypto.randomUUID(), savedAt: before?.savedAt ?? Date.now(), name, path: `${name}.glb`, ...(picture && { picture }),
    file: new Blob([(await exportGlb(model, readRig(model), [], { mesh: true })) as BlobPart]),
    rigged: { name: what.piece.path, file: await what.piece.open(), beside: await Promise.all(what.beside.map(fileOf)), stand, marks: {} as Marks, beast },
  };
}

/** Gives a four-legged model a skeleton without asking anyone. */
export async function beastAlone(what: Unrigged, plan: { turns?: number; height?: number; joints?: Readonly<Record<string, readonly number[]>> } = {}, before?: SavedCharacter, progress: (done: number, text: string) => void = () => {}): Promise<{ character: SavedCharacter; found: Beast }> {
  progress(0, "Finding the body");
  await breathe();
  const was = before?.rigged;
  let stand = was?.beast ? was.stand : standBeast(what.model);
  const larger = (plan.height ?? stand.height) / stand.height;
  if (plan.turns) stand = { ...stand, round: (stand.round + plan.turns) % 4 };
  if (plan.height) stand = { ...stand, height: plan.height };
  const standing = look(what, stand, was?.beast && !plan.turns ? { ...was.beast, at: Object.fromEntries(Object.entries(was.beast.at).map(([n, p]) => [n, p.map((v) => v * larger) as unknown as Place])) } : undefined);
  const at = new Map(standing.found.at);
  for (const [name, p] of Object.entries(plan.joints ?? {})) {
    if (!at.has(name) || name === "root") throw new Error(`A four-legged animal has no joint "${name}". It has: ${BEAST_JOINTS.join(", ")}.`);
    at.set(name, new Vector3(...(p as Place)));
    const twin = otherSide(name);
    if (twin !== name && !plan.joints![twin]) at.set(twin, new Vector3(-p[0]!, p[1]!, p[2]!));
  }
  const all = { ...standing, found: { ...standing.found, at } };
  const model = await giveBeastSkeleton(all.skins, all.skin, all.solid, at, async (done) => { progress(0.1 + done * 0.8, "Binding the skin"); await breathe(); });
  progress(0.95, "Keeping it");
  return { character: await keep(model, what, all, before), found: all.found };
}

/** Lets a person put the joints of a four-legged animal right, and builds its skeleton. */
export function rigBeast(what: Unrigged, before?: SavedCharacter): Promise<SavedCharacter | null> {
  let now!: Standing;
  let at = new Map<string, Vector3>();
  let both = true;
  const past: Map<string, Vector3>[] = [];
  const view = new BodyView(["side", "front"], true);
  const said = h("p", { class: "hint", role: "status" });
  const back = h("button", { title: "Ctrl Z", onclick: () => undo() }, "Undo");
  const go = h("button", { class: "primary" }, "Give it a skeleton");
  const attempt = async (job: () => Promise<void>) => {
    said.classList.remove("wrong");
    try { await job(); } catch (error) { console.error(error); said.classList.add("wrong"); said.textContent = error instanceof Error ? error.message : String(error); }
  };
  const refresh = () => {
    view.set(LINES.map((l) => l.map((n) => at.get(n)!)), BEAST_JOINTS.map((id) => ({ id, label: nameOf(id), at: at.get(id)!, look: /^(spine|tail_0[23]|neck_02|clavicle)/.test(id) ? "small" : "" })));
    back.disabled = !past.length;
  };
  const undo = () => { const was = past.pop(); if (was) { at = was; refresh(); } };
  view.onstart = () => { past.push(new Map(at)); };
  view.onname = (dot) => { said.classList.remove("wrong"); said.textContent = dot.label; };
  view.onmove = (id, to, by) => {
    at = new Map(at).set(id, to.clone());
    const twin = otherSide(id);
    if (both && twin !== id) at.set(twin, at.get(twin)!.clone().add(new Vector3(-by.x, by.y, by.z)));
    refresh();
  };
  const stood = (stand: Stand | null, kept?: BeastKept, older: readonly Map<string, Vector3>[] = []) => attempt(async () => {
    said.textContent = "Looking for the legs, the back and the head…";
    go.disabled = true;
    await breathe();
    now = look(what, stand ?? standBeast(what.model), kept);
    at = new Map(now.found.at);
    past.splice(0, past.length, ...older);
    view.show(now.skins.map((s) => new Mesh(s.geometry, s.material)), now.stand.height);
    refresh();
    tall.replaceChildren(slider({ label: "Height with the head", min: 0.1, max: 4, step: 0.01, value: now.stand.height, show: (v) => `${v.toFixed(2)} m`, onset: (v) => { const by = v / now.stand.height; void stood({ ...now.stand, height: v }, { shape: now.found.shape, at: keptAt(scaled(at, by)) }, past.map((p) => scaled(p, by))); } }));
    const sure = now.found.sure || kept;
    said.textContent = sure ? "Drag a dot if it is not on its joint. Zoom with the wheel." : "Four legs, a back and a head were not seen clearly. Turn it until it looks to the left in the picture from the side, or put the dots in place yourself.";
    said.classList.toggle("wrong", !sure);
    go.disabled = false;
  });
  const tall = h("div", {});
  const turn = (change: (s: Stand) => Partial<Stand>) => void stood({ ...now.stand, ...change(now.stand) });
  return new Promise((finish) => {
    let made: SavedCharacter | null = null;
    go.onclick = () => void attempt(async () => {
      go.disabled = true;
      try {
        const all = { ...now, found: { ...now.found, at } };
        const model = await giveBeastSkeleton(now.skins, now.skin, now.solid, at, async (done) => { go.textContent = `Binding the skin, ${percent(done)}`; await breathe(); });
        made = await keep(model, what, all, before);
        box.close();
      } finally { go.textContent = "Give it a skeleton"; go.disabled = false; }
    });
    const box = h("dialog", { class: "rigger", "aria-label": "Give an animal a skeleton", onclose: () => { view.close(); box.remove(); finish(made); } },
      h("div", { class: "rig-stage" }, view.element),
      h("div", { class: "tool" },
        h("h2", {}, "An animal on four legs"), said,
        check("Move both sides together", both, (on) => { both = on; }),
        h("div", { class: "buttons" }, back, h("button", { onclick: () => void stood(now.stand) }, "Find them again")),
        h("div", { class: "buttons" },
          h("button", { onclick: () => turn((s) => ({ round: (s.round + 1) % 4 })) }, "Turn it a quarter"),
          h("button", { onclick: () => turn((s) => ({ tip: (s.tip + 1) % 4 })) }, "Tip it forward")),
        tall,
        h("p", { class: "hint" }, "It gets a walk, a trot and a gallop, which you find in My animations."),
        h("div", { class: "buttons end" }, go, h("button", { onclick: () => box.close() }, "Cancel"))));
    freeKeys(box);
    box.addEventListener("keydown", (e) => { if (!box.open) return; e.stopPropagation(); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); } });
    document.body.append(box);
    box.showModal();
    void stood(before?.rigged?.beast ? before.rigged.stand : null, before?.rigged?.beast);
  });
}
