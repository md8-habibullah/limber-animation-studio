import { finds } from "../commands/words";
import { canOpen } from "../core/bundle";
import type { Motion } from "../core/motion";
import { type Group, GROUP_NAMES, groupsOf, jointsOf, onlyPart } from "../core/part";
import type { SavedMark } from "../core/store";
import { castPanel } from "./cast";
import { characters } from "./characters";
import { askName, askToDelete, filesButton, h, pick } from "./dom";
import { icon } from "./icons";
import type { Importer } from "./importer";
import { showMenu } from "./menu";
import { Moving } from "./moving";
import { posesPanel } from "./poses";
import { onSettings, settings } from "./settings";
import type { Studio } from "./studio";
import type { Timeline } from "./timeline";

/** Marks animations as favorites and with tags. */
export async function markAnimation(studio: Studio, id: string, change: { readonly star?: boolean | undefined; readonly tags?: readonly string[] | undefined }): Promise<SavedMark> {
  const was = await studio.store.one("marks", id);
  const mark: SavedMark = { id, savedAt: Date.now(), star: change.star ?? was?.star ?? false, tags: [...new Set((change.tags ?? was?.tags ?? []).map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))] };
  if (mark.star || mark.tags.length) await studio.store.put("marks", mark); else await studio.store.remove("marks", id);
  studio.emit("marks");
  return mark;
}

const TABS = ["Library", "My animations", "Poses", "Characters"] as const;
export function libraryPanel(studio: Studio, importer: Importer, timeline: () => Timeline): HTMLElement {
  let tab: (typeof TABS)[number] = "Library";
  let show = "All";
  let current = "";
  let marks = new Map<string, SavedMark>();
  const moving = new Moving(studio);
  const search = h("input", { type: "search", placeholder: "Search animations", "aria-label": "Search animations", oninput: () => list() });
  const names = [...new Set(studio.library.index.clips.map((c) => c.category))];
  const filter = h("div", {});
  const rows = h("ul", { class: "rows" });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const worn = h("div", { class: "cast" });
  const cast = castPanel(studio, importer);
  const poses = posesPanel(studio);
  const filters = h("div", { class: "filters" }, search, filter);
  const bring = h("div", { class: "door-more" }, filesButton("Import animations", (files) => void importer.bringFiles(files, "motions"), { accept: canOpen, many: true, title: "FBX, GLB, BVH or VRMA files, or a ZIP" }), h("small", {}, "or drop them anywhere"));

  const showFilter = () => {
    const tags = [...new Set([...marks.values()].flatMap((m) => m.tags))].sort();
    const options = [["All", "All"], ["*", "Favorites"], ...(tab === "Library" ? names.map((n) => [n, n]) : []), ...tags.map((t) => [`#${t}`, `Tag: ${t}`])] as [string, string][];
    if (!options.some(([v]) => v === show)) show = "All";
    filter.replaceChildren(pick("Show", options, show, (v) => { show = v; list(); }));
  };
  interface Row { readonly id: string; readonly name: string; readonly about: string; readonly category: string; readonly title?: string; readonly read: () => Motion; readonly open: () => void; readonly mine?: () => void; readonly rename?: () => void }
  const row = (r: Row) => {
    const mark = marks.get(r.id);
    // Marked only once it is on the stage: an animal refuses what is made for people.
    const use = () => { moving.hide(); void studio.attempt(() => { r.open(); current = r.id; studio.setPlaying(true); }).then(list); };
    const put = () => void studio.attempt(() => timeline().putStrip(r.read()));
    const star = () => void studio.attempt(async () => { await markAnimation(studio, r.id, { star: !mark?.star }); });
    const more = (e: MouseEvent) => {
      e.preventDefault();
      moving.hide();
      const part = (g: Group) => ({ name: GROUP_NAMES[g], run: () => void studio.attempt(() => {
        const over = r.read();
        studio.open({ ...onlyPart(studio.rig, studio.baked(), over, jointsOf(studio.body, g)), name: `${studio.motion.name}, ${over.name.toLowerCase()}` }, `${over.name} on ${GROUP_NAMES[g].toLowerCase()}`);
      }) });
      showMenu(e, [
        { name: "Use", run: use }, { name: "Play it after what is there", run: put },
        { name: "Use on a part of the body", run: () => showMenu(e, groupsOf(studio.body).map(part)) }, "line",
        { name: mark?.star ? "No longer a favorite" : "Favorite", run: star },
        { name: "Tags", run: () => void studio.attempt(async () => { const said = await askName("Tags, with commas between them", mark?.tags.join(", ") ?? "", "Keep"); if (said !== null) await markAnimation(studio, r.id, { tags: said.split(",") }); }) },
        mark?.tags.length && { name: "Take its tags away", run: () => void studio.attempt(async () => { await markAnimation(studio, r.id, { tags: [] }); }) },
        r.rename && { name: "Rename", run: r.rename }, r.mine && { name: "Delete", run: r.mine },
      ]);
    };
    const button = h("button", { class: "row", draggable: true, "aria-pressed": String(current === r.id), title: r.title, onclick: use, oncontextmenu: more, ondragstart: (e: DragEvent) => { e.dataTransfer!.setData("text/limber-animation", r.id); e.dataTransfer!.effectAllowed = "copy"; } },
      h("span", {}, r.name), mark?.tags.length ? h("small", { class: "tag" }, mark.tags.join(", ")) : null, h("small", {}, r.about));
    moving.attach(button, r.id, r.read);
    return h("li", {}, button,
      h("button", { class: `quiet-button star${mark?.star ? " on" : ""}`, "aria-label": `${r.name}: favorite`, "aria-checked": String(Boolean(mark?.star)), role: "switch", title: "Favorite", onclick: star }, icon("star")),
      r.mine ? h("button", { class: "quiet-button", "aria-label": `Delete ${r.name}`, title: "Delete", onclick: r.mine }, "Delete") : null);
  };

  const turnTo = (name: typeof tab) => { if (tab !== name) search.value = ""; tab = name; showFilter(); list(); };
  const list = () => {
    moving.hide();
    tabs.replaceChildren(...TABS.map((name) => h("button", { role: "tab", "aria-selected": String(tab === name), onclick: () => turnTo(name) }, name)));
    const mine = tab === "My animations";
    const animations = mine || tab === "Library";
    bring.hidden = !mine;
    cast.hidden = tab !== "Characters";
    poses.hidden = tab !== "Poses";
    rows.hidden = filters.hidden = !animations;
    worn.hidden = tab === "Characters";
    if (!animations) return;
    const words = search.value.split(/\s+/).filter(Boolean);
    const all: Row[] = mine
      ? studio.saved.map((s): Row => ({
        id: s.id, name: s.motion.name, about: `${s.motion.frames} frames`, category: "", read: () => studio.savedMotion(s), open: () => studio.openSaved(s),
        mine: () => void studio.attempt(async () => { if (await askToDelete(`Delete "${s.motion.name}"?`, "It is deleted from this computer. This cannot be undone.")) await studio.forget(s); }),
        rename: () => void studio.attempt(async () => { const name = await askName("Name for this animation", s.motion.name); if (name) { await studio.store.put("motions", { ...s, motion: { ...s.motion, name } }); await studio.loadSaved(); } }),
      }))
      : studio.library.index.clips.map((c): Row => ({ id: c.id, name: c.name, about: `${(c.frames / c.fps).toFixed(1)} s`, category: c.category, title: c.travels > 0.1 ? `Travels ${c.travels} m` : "Stays on the spot", read: () => studio.libraryMotion(c.id), open: () => studio.openClip(c.id) }));
    const found = all.filter((r) => {
      const mark = marks.get(r.id);
      return (show === "All" || (show === "*" ? mark?.star : show.startsWith("#") ? mark?.tags.includes(show.slice(1)) : r.category === show)) && words.every((w) => finds(w, `${r.name} ${r.category} ${mark?.tags.join(" ") ?? ""}`));
    });
    rows.replaceChildren(...found.map(row));
    if (!found.length) rows.append(h("li", { class: "empty" }, show === "*" ? "No favorites yet. Point at an animation and click its star." : mine && !studio.saved.length ? "Nothing here yet. Bring in animations, or use Save in the top bar to keep what is on the stage." : "No animation matches. Try one word, such as walk or sword."));
  };

  const people = async () => {
    const all = await characters(studio.store);
    worn.replaceChildren(pick("Character", [...(all.some((c) => c.id === studio.character.id) ? [] : [[studio.character.id, studio.character.name] as const]), ...all.map((c) => [c.id, c.name] as const)], studio.character.id, (id) =>
      void studio.attempt(async () => studio.wear(await all.find((c) => c.id === id)!.load()))));
  };
  const readMarks = async () => { marks = new Map((await studio.store.all("marks")).map((m) => [m.id, m])); showFilter(); list(); };
  studio.on("saved", list);
  studio.on("marks", () => void readMarks());
  studio.on(["character", "cast"], () => void people());
  // Setup is where a character comes in, and Browse where an animation is chosen.
  const forSpace = () => { const { workspace } = settings(); if (workspace === "Setup") turnTo("Characters"); else if (workspace === "Browse" && tab === "Characters") turnTo("Library"); };
  onSettings((was) => { if (was.workspace !== settings().workspace) forSpace(); });
  showFilter();
  list();
  forSpace();
  void people();
  void readMarks();
  return h("aside", { class: "panel library", "aria-label": "Library", "data-help": "library" }, tabs, filters, bring, rows, poses, worn, cast);
}
