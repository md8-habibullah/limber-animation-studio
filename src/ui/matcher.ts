import { Box3, Group, type Object3D, Vector3 } from "three";
import { FINGERS, NEEDED, partLabel, type Parts, twinOf, withSpineOf, wrongWith } from "../core/match";
import type { RigSource } from "../core/rig";
import { BodyView, type Dot } from "./bodyview";
import { h, showBox } from "./dom";

const TALL = 1.75;
const GROUPS: readonly (readonly [string, readonly string[]])[] = [
  ["Middle", ["pelvis", "neck", "head"]],
  ...([["l", "Left"], ["r", "Right"]] as const).flatMap(([s, side]) => [
    [`${side} arm`, ["clavicle", "upperarm", "lowerarm", "hand"].map((p) => `${p}_${s}`)] as const,
    [`${side} leg`, ["thigh", "calf", "foot", "toe"].map((p) => `${p}_${s}`)] as const,
  ]),
];
const otherSide = (part: string) => part.replace(/_([lr])$/, (_, s: string) => (s === "l" ? "_r" : "_l"));

export interface Unpaired {
  readonly name: string;
  readonly model: Object3D;
  readonly source: RigSource;
  /** What is known already. */
  readonly parts: Parts;
  readonly why: string;
  /** Whether it has a body, which could be given a new skeleton instead. */
  readonly canMake: boolean;
}

/** Lets a person say which bone is which part of the body. Gives back null when they change their mind. */
export function pairBones({ name, model, source, parts: known, why, canMake }: Unpaired): Promise<Parts | "make" | null> {
  const { rig } = source;
  let parts: Record<string, string> = Object.fromEntries(Object.entries(known).filter(([p]) => !/^spine/.test(p)));
  let now: string | null = NEEDED.find((p) => !parts[p]) ?? null;
  const past: Record<string, string>[] = [];

  const view = new BodyView(["front", "side"], false);
  const turned = new Group();
  const holder = new Group();
  holder.add(turned);
  turned.add(model);
  model.traverse((o) => { o.frustumCulled = false; });
  let at: Vector3[] = [];
  /** Stands it on the floor at a person's height, however its file had it. */
  const place = () => {
    holder.scale.setScalar(1);
    holder.position.set(0, 0, 0);
    holder.updateMatrixWorld(true);
    const box = new Box3().setFromObject(turned);
    for (const o of source.objects) box.expandByPoint(o.getWorldPosition(new Vector3()));
    const size = box.getSize(new Vector3());
    const middle = box.getCenter(new Vector3());
    const by = TALL / Math.max(size.y, size.x * 0.75, 1e-9);
    holder.scale.setScalar(by);
    holder.position.set(-middle.x * by, -box.min.y * by, -middle.z * by);
    holder.updateMatrixWorld(true);
    at = source.objects.map((o) => o.getWorldPosition(new Vector3()));
    view.show([holder], TALL);
    show();
  };

  const said = h("p", { class: "hint", role: "status" });
  const wrong = h("p", { class: "doubt-list" });
  const list = h("div", { class: "pairs" });
  const use = h("button", { class: "primary" }, "Use these bones");
  const back = h("button", { title: "Ctrl Z", onclick: () => undo() }, "Undo");
  const undo = () => { const was = past.pop(); if (was) { parts = was; show(); } };

  const put = (part: string, bone: number) => {
    past.push({ ...parts });
    const names = rig.bones.map((b) => b.name);
    const set = (p: string, i: number) => {
      // A bone can only be one part, so it leaves the part it was.
      for (const [q, n] of Object.entries(parts)) if (n === names[i] && q !== p) delete parts[q];
      if (i < 0) delete parts[p];
      else parts[p] = names[i]!;
    };
    /** The three joints of a finger from its first, down the bones that hang from it. */
    const chain = (p: string, i: number) => {
      const finger = /^([a-z]+)1_([lr])$/.exec(p);
      set(p, i);
      if (!finger) return;
      for (let n = 2, from = i; n < 4; n++) {
        from = from < 0 ? -1 : rig.bones.findIndex((b) => b.parent === from);
        set(`${finger[1]}${n}_${finger[2]}`, from);
      }
    };
    chain(part, bone);
    const other = otherSide(part);
    if (bone >= 0 && other !== part && !parts[other]) {
      const twin = twinOf(rig, bone);
      if (twin >= 0 && !Object.values(parts).includes(names[twin]!)) chain(other, twin);
    }
    now = NEEDED.find((p) => !parts[p]) ?? null;
    show();
  };
  const row = (part: string) => {
    const select = h("select", { "aria-label": partLabel(part), onchange: () => put(part, rig.find(select.value)), onfocus: () => { if (now !== part) { now = part; mark(); } } },
      h("option", { value: "" }, NEEDED.includes(part) ? "Choose its bone" : "None"), rig.bones.map((b) => h("option", { value: b.name }, b.name)));
    const el = h("div", { class: "pair", onclick: () => { now = part; mark(); } }, h("span", {}, partLabel(part).replace(/^(Left|Right) (.)/, (_, _s, c: string) => c.toUpperCase()).replace(/ 1$/, "")), select);
    rows.set(part, { el, select });
    return el;
  };
  const rows = new Map<string, { el: HTMLElement; select: HTMLSelectElement }>();
  list.append(...GROUPS.map(([title, all]) => h("fieldset", {}, h("legend", {}, title), ...all.map(row))));
  const hands = h("details", {}, h("summary", {}, "Fingers"), h("p", { class: "hint" }, "Choose the first bone of each finger. The rest of it follows."),
    ...([["l", "Left hand"], ["r", "Right hand"]] as const).map(([s, title]) => h("fieldset", {}, h("legend", {}, title), ...FINGERS.map((f) => row(`${f}1_${s}`)))));
  list.append(hands);

  const mark = () => {
    const partOf = new Map(Object.entries(parts).map(([p, n]) => [n, p]));
    const dots: Dot[] = rig.bones.map((b, i) => {
      const part = partOf.get(b.name);
      return { id: b.name, label: part ? `${b.name}: ${partLabel(part)}` : b.name, at: at[i]!, look: !part ? "small free" : part === now ? "picked" : /\d/.test(part) ? "small" : "" };
    });
    // Later dots lie on top, and the paired ones matter more.
    dots.sort((a, b) => Number(!a.look!.includes("free")) - Number(!b.look!.includes("free")));
    view.set(rig.bones.flatMap((b, i) => (b.parent < 0 ? [] : [[at[b.parent]!, at[i]!]])), dots);
    for (const [p, { el, select }] of rows) {
      el.classList.toggle("now", p === now);
      el.classList.toggle("open", NEEDED.includes(p) && !parts[p]);
      if (select.value !== (parts[p] ?? "")) select.value = parts[p] ?? "";
    }
    said.textContent = now ? `Now click the bone of the ${partLabel(now).toLowerCase()} in the picture, or choose it from the list.` : "Every part has its bone. Click a part to change it.";
  };
  const show = () => {
    mark();
    const problem = wrongWith(rig, parts);
    wrong.textContent = problem ?? "";
    wrong.hidden = !problem;
    use.disabled = Boolean(problem);
    back.disabled = !past.length;
  };
  view.onpick = (bone) => {
    if (now) { put(now, rig.find(bone)); return; }
    now = Object.entries(parts).find(([, n]) => n === bone)?.[0] ?? null;
    mark();
    rows.get(now ?? "")?.el.scrollIntoView({ block: "nearest" });
  };
  view.onname = (dot) => { said.textContent = dot.label; };

  return new Promise((finish) => {
    let answer: Parts | "make" | null = null;
    use.onclick = () => { answer = withSpineOf(rig, parts); box.close(); };
    const box = showBox({ class: "rigger", "aria-label": "Pair its bones", onclose: () => { view.close(); model.removeFromParent(); finish(answer); } },
      h("div", { class: "rig-stage" }, view.element),
      h("div", { class: "tool" }, h("h2", {}, `Which bone is which? ${name}`), h("p", { class: "hint" }, why, " Your answer is kept for every other file with this skeleton."),
        h("p", { class: "hint" }, "Its left is on the right of the first picture when it faces you. For an animal, the front legs are its arms."),
        said, wrong, list,
        h("div", { class: "buttons" }, back,
          h("button", { onclick: () => { turned.rotation.y += Math.PI / 2; place(); } }, "Turn it a quarter"),
          h("button", { onclick: () => { turned.rotation.x -= Math.PI / 2; place(); } }, "Tip it")),
        h("div", { class: "buttons end" }, use, canMake && h("button", { title: "Its own bones are left out and new ones are made for its shape", onclick: () => { answer = "make"; box.close(); } }, "Make a new skeleton"), h("button", { class: "quiet-button", onclick: () => box.close() }, "Cancel"))));
    box.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); } });
    turned.rotation.order = "YXZ";
    turned.updateMatrixWorld(true);
    const size = new Box3().setFromPoints(source.objects.map((o) => o.getWorldPosition(new Vector3()))).getSize(new Vector3());
    if (size.z > size.y * 1.3) turned.rotation.x = -Math.PI / 2;
    place();
    // Feet point ahead, so the lowest bones tell which way it faces.
    const ahead = new Vector3();
    rig.bones.forEach((b, i) => { if (b.parent >= 0 && at[i]!.y < TALL * 0.08) ahead.add(at[i]!).sub(at[b.parent]!); });
    const turns = Math.round(Math.atan2(ahead.x, ahead.z) / (Math.PI / 2));
    if (ahead.setY(0).length() > TALL * 0.03 && turns) { turned.rotation.y = (-turns * Math.PI) / 2; place(); }
  });
}
