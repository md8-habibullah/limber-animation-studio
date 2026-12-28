import type { SavedCharacter } from "../core/store";
import { canOpen } from "../core/bundle";
import { BUILT_IN, builtIn, LIBRARY, loadCharacter, painted, shownName } from "./characters";
import { draw } from "./bodyview";
import { askName, askToDelete, check, filesButton, h } from "./dom";
import type { Importer } from "./importer";
import { portraitOf } from "./portrait";
import type { Studio } from "./studio";

/** A standing figure for the two doors, with its joints or without. */
function figure(joints: boolean): SVGElement {
  const svg = draw("svg", { viewBox: "0 0 64 72", "aria-hidden": "true" });
  svg.append(draw("path", { class: "flesh", d: "M32 5a7 7 0 0 1 3 13l0 3 9 3 12 14-4 4-11-10 0 14 4 22-6 0-6-20-2 0-6 20-6 0 4-22 0-14-11 10-4-4 12-14 9-3 0-3a7 7 0 0 1 3-13z" }));
  if (joints) {
    svg.append(draw("path", { class: "bone", d: "M32 13V42M54 40L43 27H21L10 40M39 66L36 54 32 42 28 54 25 66" }));
    for (const [x, y] of [[32, 13], [32, 27], [43, 27], [21, 27], [54, 40], [10, 40], [32, 42], [36, 54], [28, 54], [39, 66], [25, 66]]) svg.append(draw("circle", { cx: x!, cy: y!, r: 2.4 }));
  }
  return svg;
}

/** The characters: two ways to bring one in, all there are, and what can be done with the chosen one. */
export function castPanel(studio: Studio, importer: Importer): HTMLElement {
  const { store } = studio;
  const grid = h("ul", { class: "tiles" });
  const about = h("div", { class: "cast" });
  let own: SavedCharacter[] = [];
  /** Set while one that cannot go on the stage yet is chosen. */
  let waiting: string | null = null;
  let urls: string[] = [];

  const wear = (id: string) => void studio.attempt(async () => {
    const builtin = BUILT_IN.find(([b]) => b === id);
    const saved = own.find((c) => c.id === id);
    if (saved?.waiting) { waiting = id; show(); return; }
    waiting = null;
    const character = await painted(store, builtin ? await builtIn(builtin[0], builtin[1]) : await loadCharacter(saved!));
    // Characters from before 0.2 were kept without a picture. It is taken before the model goes on the stage.
    const picture = saved && !saved.picture ? await portraitOf(character.model) : null;
    studio.wear(character);
    if (picture) { await store.put("characters", { ...saved!, picture }); studio.emit("cast"); }
  });
  const remove = (c: SavedCharacter) => {
    void studio.attempt(async () => {
      if (!await askToDelete(`Delete "${shownName(c)}"?`, "It is deleted from this browser. Animations stay, but storyboard shots with this character can no longer be opened. This cannot be undone.")) return;
      await store.remove("characters", c.id);
      if (waiting === c.id) waiting = null;
      if (studio.character.id === c.id) studio.wear(await builtIn("mannequin", "Mannequin"));
      studio.forgetCharacter(c.id);
      studio.emit("cast");
    });
  };
  const rename = (c: SavedCharacter) => {
    void studio.attempt(async () => {
      const name = await askName("Name for this character", shownName(c));
      if (!name) return;
      await store.put("characters", { ...c, path: c.path ?? c.name, name });
      if (studio.character.id === c.id) (studio.character as { name: string }).name = name;
      studio.emit("cast");
    });
  };

  const tile = (id: string, name: string, picture: string | null, state: string, look = "") => {
    const now = (waiting ?? studio.character.id) === id;
    return h("li", {}, h("button", { class: `tile ${look}`, "aria-pressed": String(now), title: name, onclick: () => wear(id) },
      h("span", { class: "face" }, picture ? h("img", { src: picture, alt: "" }) : null), h("span", { class: "tile-name" }, name), h("small", {}, state)));
  };
  const show = () => {
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    const url = (b: Blob | undefined) => { if (!b) return null; const u = URL.createObjectURL(b); urls.push(u); return u; };
    grid.replaceChildren(...own.map((c) => tile(c.id, shownName(c), url(c.picture), c.waiting ?? (c.rigged ? "Rigged here" : "Ready"), c.waiting ? "waiting" : "")),
      ...BUILT_IN.map(([id, name]) => tile(id, name, `${LIBRARY}characters/${id}.webp`, "Ready")));

    const c = own.find((x) => x.id === (waiting ?? studio.character.id));
    const bones = `${studio.rig.size} bones`;
    about.replaceChildren(h("h2", {}, c ? shownName(c) : studio.character.name),
      h("p", { class: "hint" }, !c ? (studio.character.shape ? "Built under Animals." : `Comes with Limber. ${bones}.`)
        : c.waiting ? (c.waiting === "Needs a skeleton" ? "It cannot move until it has a skeleton." : "It cannot move until you say which bone is which.")
        : c.rigged ? `Its skeleton was made here. ${bones}.` : `Keeps the skeleton it came with. ${bones}.`));
    if (!c) return;
    about.append(h("div", { class: "buttons" },
      c.waiting ? h("button", { class: "primary", onclick: () => void importer.finish(c) }, c.waiting === "Needs a skeleton" ? "Give it a skeleton" : "Pair its bones") : null,
      !c.waiting && c.rigged ? h("button", { onclick: () => void importer.moveJoints(c) }, "Move its joints") : null,
      !c.waiting && !c.rigged ? h("button", { title: "Copies the animations in its own file to My animations", onclick: () => void importer.takeMotions(c) }, "Take its animations") : null,
      !c.waiting && !c.rigged ? h("button", { title: "Say which bone is which part of the body", onclick: () => void importer.pairAgain(c) }, "Pair its bones") : null,
      h("button", { class: "quiet-button", onclick: () => rename(c) }, "Rename"),
      h("button", { class: "quiet-button", onclick: () => remove(c) }, "Delete")), c.waiting ? "" : pieces(c) ?? "");
  };
  /** The pieces of the character on the stage, to put away or take out again. */
  const pieces = (c: SavedCharacter) => {
    const all = studio.character.pieces ?? [];
    if (all.length < 2) return null;
    return h("details", { open: opened, ontoggle: (e: Event) => { opened = (e.target as HTMLDetailsElement).open; } }, h("summary", {}, `Its ${all.length} pieces`),
      h("div", { class: "pieces" }, ...all.map((p) => check(p.name, p.mesh.parent !== null, (on) => void studio.attempt(async () => {
        if (on) p.parent.add(p.mesh); else p.mesh.removeFromParent();
        studio.emit("frame");
        const saved = (await store.one("characters", c.id)) ?? c;
        await store.put("characters", { ...saved, hidden: all.filter((x) => !x.mesh.parent).map((x) => x.name) });
      })))));
  };
  let opened = false;
  const load = () => void studio.attempt(async () => {
    own = await store.all("characters");
    if (waiting && !own.find((c) => c.id === waiting)?.waiting) waiting = null;
    show();
  });
  studio.on("character", () => { waiting = null; });
  studio.on(["character", "cast"], load);
  load();

  const door = (which: "rigged" | "unrigged", title: string, text: string) =>
    filesButton([figure(which === "rigged"), h("strong", {}, title), h("small", {}, text)], (files) => void importer.bringFiles(files, which), { accept: canOpen, many: true, class: "door" });
  return h("div", { class: "cast-panel" },
    h("div", { class: "doors" }, door("rigged", "Rigged character", "Keeps its skeleton"), door("unrigged", "Unrigged model", "Rigged here")),
    h("div", { class: "door-more" }, filesButton("Choose a folder", (files) => void importer.bringFiles(files, null), { folder: true }), h("small", {}, "or drop files, folders and ZIPs anywhere")),
    grid, about);
}
