import { Vector3 } from "three";
import { type Group, GROUP_NAMES, groupsOf, jointsOf } from "../core/part";
import { Pose } from "../core/pose";
import { FINGERS } from "../core/match";
import { fits } from "../commands/keys";
import { draw } from "./bodyview";
import { askName, h } from "./dom";
import { icon } from "./icons";
import { showMenu } from "./menu";
import { posable } from "./picking";
import type { Studio } from "./studio";

const PLACE = "limber.groups";
interface OwnGroup { readonly name: string; readonly joints: readonly string[] }
const ownGroups = (): OwnGroup[] => { try { return JSON.parse(localStorage.getItem(PLACE) ?? "[]") as OwnGroup[]; } catch { return []; } };
const keepGroups = (all: readonly OwnGroup[]) => { try { localStorage.setItem(PLACE, JSON.stringify(all)); } catch { /* They last until the window closes. */ } };

/** The skeleton as a picture and as a tree, and the parts of the body that tools can be kept to. */
export function jointsPanel(studio: Studio): HTMLElement {
  const picture = h("div", { class: "body-map" });
  const parts = h("ul", { class: "parts" });
  const tree = h("ul", { class: "tree", role: "tree", "aria-label": "All joints" });
  const search = h("input", { type: "search", placeholder: "Find a joint", "aria-label": "Find a joint", oninput: () => showTree() });
  const closed = new Set<number>();
  let dots = new Map<number, Element[]>();
  let rows = new Map<number, HTMLElement>();

  const pickJoint = (bone: number, e: MouseEvent) => studio.select(bone, e.shiftKey || e.ctrlKey || e.metaKey ? "toggle" : "only");
  const menuFor = (bone: number) => (e: MouseEvent) => {
    e.preventDefault();
    const { rig } = studio;
    const below = rig.bones.flatMap((_, i) => (i === bone || rig.isUnder(i, bone) ? [i] : []));
    showMenu(e, [
      { name: "Pick it with all that hangs on it", run: () => studio.pickAll(below) },
      { name: "Change only these", run: () => studio.setMask(studio.body.nameOf(bone), new Set(below)) },
      studio.mask && { name: "Change the whole body again", run: () => studio.setMask("", null) },
    ]);
  };

  /** Draws joints where `flat` puts them, with limbs between them. */
  const drawJoints = (bones: readonly number[], flat: (at: Vector3) => [number, number], label: string, thick: number, dot: number) => {
    const pose = new Pose(studio.rig);
    const at = new Map(bones.map((b) => [b, flat(pose.getWorldPos(b))] as const));
    const xs = [...at.values()].map(([x]) => x), ys = [...at.values()].map(([, y]) => y);
    const [left, right, low, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const room = thick * 1.3;
    const svg = draw("svg", { viewBox: `${left - room} ${-top - room} ${right - left + 2 * room} ${top - low + 2 * room}`, role: "group", "aria-label": label });
    const limbs = draw("g", { class: "limbs", "stroke-width": thick });
    const joints = draw("g", { class: "dots" });
    for (const [b, [x, y]] of at) {
      const up = studio.rig.bones[b]!.parent;
      const from = up >= 0 && up !== studio.body.find("root") ? at.get(up) : undefined;
      if (from) limbs.append(draw("line", { x1: from[0], y1: -from[1], x2: x, y2: -y, "data-bone": b }));
      const c = draw("circle", { cx: x, cy: -y, r: dot, "data-bone": b });
      const name = draw("title", {});
      name.textContent = studio.body.nameOf(b);
      c.append(name);
      c.addEventListener("click", (e) => pickJoint(b, e as MouseEvent));
      c.addEventListener("contextmenu", (e) => menuFor(b)(e as MouseEvent));
      joints.append(c);
      dots.set(b, [...(dots.get(b) ?? []), c]);
    }
    svg.append(limbs, joints);
    return svg;
  };
  const hand = (side: "l" | "r") => {
    const { body, rig } = studio;
    const all = [...jointsOf(body, `hand_${side}`)].filter((b) => b >= 0 && !/leaf|_end$/i.test(rig.bones[b]!.name));
    if (all.length < 6) return null;
    const pose = new Pose(rig);
    const wrist = pose.getWorldPos(all[0]!);
    const root = (f: string) => { const b = body.find(`${f}1_${side}`); return b < 0 ? null : pose.getWorldPos(b); };
    const roots = FINGERS.filter((f) => f !== "thumb").flatMap((f) => root(f) ?? []);
    if (roots.length < 2) return null;
    // The palm seen flat, with the fingers up.
    const up = roots.reduce((a, b) => a.clone().add(b), new Vector3()).divideScalar(roots.length).sub(wrist).normalize();
    const across = roots[0]!.clone().sub(roots.at(-1)!);
    across.addScaledVector(up, -across.dot(up)).normalize();
    if (side === "l") across.negate();
    const size = roots[0]!.distanceTo(wrist);
    return drawJoints(all, (p) => { const d = p.sub(wrist); return [(d.dot(across) / size) * 40 * (side === "l" ? -1 : 1), (d.dot(up) / size) * 40]; }, side === "l" ? "Left hand" : "Right hand", 11, 5);
  };
  const showPicture = () => {
    dots = new Map();
    const { rig, body } = studio;
    const four = body.fourLegged;
    const bones = posable(studio).filter((i) => i !== body.find("root"));
    const pose = new Pose(rig);
    const tall = Math.max(0.2, ...bones.map((b) => pose.getWorldPos(b).y));
    const scale = 200 / tall;
    // A person from the front, as seen from the stage. An animal from its left, a little from ahead.
    const main = drawJoints(bones, four ? (p) => [(p.z * 0.95 - p.x * 0.45) * scale * -1, (p.y + p.x * 0.18) * scale] : (p) => [p.x * scale, p.y * scale], "Body", 13, 5.5);
    const hands = four ? [] : [hand("r"), hand("l")].filter((s): s is NonNullable<typeof s> => Boolean(s));
    picture.replaceChildren(main, ...(hands.length ? [h("div", { class: "hand-maps" }, ...hands)] : []));
  };

  const showParts = () => {
    const { body, rig, mask } = studio;
    const row = (name: string, joints: ReadonlySet<number>, own?: OwnGroup) => {
      const only = mask?.name === name;
      return h("li", { class: only ? "picked" : "" },
        h("button", { class: "row", title: "Pick these joints", onclick: () => studio.pickAll(joints), oncontextmenu: own && ((e: MouseEvent) => { e.preventDefault(); showMenu(e, [{ name: "Delete this group", run: () => { keepGroups(ownGroups().filter((g) => g.name !== own.name)); showParts(); } }]); }) }, h("span", {}, name)),
        h("button", { class: "quiet-button", "aria-pressed": String(only), title: only ? "Change the whole body again" : "Poses, tools and library animations change only these joints", onclick: () => studio.setMask(name, only ? null : joints) }, "Only"));
    };
    const mine = ownGroups().map((g) => [g, new Set(g.joints.flatMap((n) => { const i = rig.bones.findIndex((b) => b.name === n); return i < 0 ? [] : [i]; }))] as const).filter(([, j]) => j.size);
    parts.replaceChildren(...groupsOf(body).map((g: Group) => row(GROUP_NAMES[g], jointsOf(body, g))), ...mine.map(([g, j]) => row(g.name, j, g)));
  };
  const keep = h("button", { title: "Keeps the picked joints as a group", onclick: () => void studio.attempt(async () => {
    const name = await askName("Name for this group", "My group");
    if (!name) return;
    keepGroups([...ownGroups().filter((g) => g.name !== name), { name, joints: [...studio.picked].map((b) => studio.rig.bones[b]!.name) }]);
    showParts();
  }) }, "Keep the picked joints as a group");

  const showTree = () => {
    const { bones } = studio.rig;
    const word = search.value.trim();
    rows = new Map();
    const depth = bones.map(() => 0);
    const hidden = bones.map(() => false);
    const list: HTMLElement[] = [];
    bones.forEach((b, i) => {
      if (b.parent >= 0) { depth[i] = depth[b.parent]! + 1; hidden[i] = hidden[b.parent]! || closed.has(b.parent); }
      const name = studio.body.nameOf(i);
      if (word ? !fits(word, name) && !fits(word, b.name) : hidden[i]) return;
      const has = bones.some((c) => c.parent === i);
      const li = h("li", { role: "treeitem", style: `--deep: ${word ? 0 : Math.min(depth[i]!, 12)}`, "aria-expanded": has ? String(!closed.has(i)) : undefined },
        has && !word ? h("button", { class: "fold", "aria-label": closed.has(i) ? "Unfold" : "Fold", onclick: () => { if (!closed.delete(i)) closed.add(i); showTree(); } }) : h("i", { class: "fold" }),
        h("button", { class: "row", onclick: (e: MouseEvent) => pickJoint(i, e), oncontextmenu: menuFor(i) }, h("span", {}, name), name !== b.name && h("small", {}, b.name)));
      rows.set(i, li);
      list.push(li);
    });
    tree.replaceChildren(...list);
    if (!list.length) tree.append(h("li", { class: "empty" }, "No joint has that name."));
    mark(false);
  };

  const mark = (scroll = true) => {
    const { picked, selected, mask } = studio;
    for (const [b, all] of dots) for (const c of all) { c.classList.toggle("picked", picked.has(b)); c.classList.toggle("off", Boolean(mask && !mask.joints.has(b))); }
    for (const [b, li] of rows) { li.setAttribute("aria-selected", String(picked.has(b))); li.classList.toggle("off", Boolean(mask && !mask.joints.has(b))); }
    keep.hidden = picked.size < 2;
    if (scroll && panel.isConnected) rows.get(selected)?.scrollIntoView({ block: "nearest" });
  };
  const panel = h("aside", { class: "panel joints", "aria-label": "Joints", "data-help": "screen#joints" }, picture,
    h("details", { open: true }, h("summary", {}, "Parts of the body"), parts, keep), h("details", { class: "expert", open: true }, h("summary", {}, "All joints"), search, tree));
  studio.on("character", () => { closed.clear(); showPicture(); showParts(); showTree(); mark(); });
  studio.on("selection", () => mark());
  studio.on("mask", () => { showParts(); mark(false); });
  showPicture();
  showParts();
  showTree();
  mark();
  return panel;
}

/** Says on the stage that only a part of the body is changed, so nobody wonders why the rest stands still. */
export function maskSign(studio: Studio): HTMLElement {
  const sign = h("div", { class: "mask-sign", role: "status", hidden: true });
  studio.on("mask", () => {
    sign.hidden = !studio.mask;
    if (studio.mask) sign.replaceChildren(h("span", {}, `Only ${studio.mask.name.replace(/^./, (c) => (studio.mask!.name.includes("_") ? c : c.toLowerCase()))}`), h("button", { class: "quiet-button", title: "Change the whole body again", "aria-label": "Change the whole body again", onclick: () => studio.setMask("", null) }, icon("close")));
  });
  return sign;
}
