import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/bangers/latin-400.css";
import "@fontsource/comic-neue/latin-700.css";
import "@fontsource/comic-neue/latin-700-italic.css";
import "./style.css";
import { Library } from "./core/library";
import { Store } from "./core/store";
import { builtIn, LIBRARY } from "./ui/characters";
import { h } from "./ui/dom";
import { animalPanel } from "./ui/animals";
import { comicPanel } from "./ui/comic";
import { directorPanel, spritePanel, weaponPanel } from "./ui/labs";
import { exportButton, projectButton } from "./ui/files";
import { acceptDrops, Importer } from "./ui/importer";
import { joinPanel, shapePanel } from "./ui/edit";
import { fallPanel, libraryPanel, posePanel, weightPanel } from "./ui/panels";
import { Board, storyPanel } from "./ui/story";
import { Studio } from "./ui/studio";
import { Timeline } from "./ui/timeline";
import { viewButton, Viewport } from "./ui/viewport";

const app = document.getElementById("app")!;

async function start(): Promise<void> {
  const [library, store, character] = await Promise.all([Library.load(LIBRARY), Store.open(), builtIn("mannequin", "Mannequin"),
    ...[400, 500, 600].map((weight) => document.fonts.load(`${weight} 13px Barlow`))]);
  const studio = new Studio(library, store, character, "Walk_Loop");
  const board = new Board(studio);
  const importer = new Importer(studio, board);
  const stage = h("main", { class: "stage", "aria-label": "Character view" });
  const note = h("p", { class: "note", role: "status", hidden: true });
  const tools = h("aside", { class: "panel tools", "aria-label": "Tools" });
  const tabs = h("nav", { class: "tabs", "aria-label": "Tools" });
  const name = h("span", { class: "title" });
  const header = h("div", { class: "holder" });
  app.append(
    h("header", { class: "top" }, h("strong", { class: "brand" }, "Limber"), tabs, h("span", { class: "gap" }), name,
      h("button", { onclick: () => {
        const as = prompt("Name for this animation", studio.shown.name)?.trim();
        if (as) void studio.attempt(() => studio.save(as));
      } }, "Save"), header),
    libraryPanel(studio, importer), stage, tools);
  const view = new Viewport(stage, studio);
  stage.append(note, viewButton(view));
  const timeline = new Timeline(studio);
  app.append(timeline.element);

  header.replaceWith(projectButton(studio, board), exportButton(studio, view));
  const panels = { Pose: posePanel(studio, view), Shape: shapePanel(studio), Weight: weightPanel(studio), Join: joinPanel(studio), Fall: fallPanel(studio, view), Weapons: weaponPanel(studio, view), Direct: directorPanel(studio, view), Sprites: spritePanel(studio, view), Animals: animalPanel(studio), Story: storyPanel(studio, view, board), Comic: comicPanel(studio, stage, board) };
  // These work with a person's arms and get-up animations.
  const forPeople: readonly (keyof typeof panels)[] = ["Fall", "Weapons", "Direct"];
  let now: keyof typeof panels = "Pose";
  const open = (which: keyof typeof panels) => {
    panels[now].dispatchEvent(new Event("left"));
    now = which;
    app.classList.toggle("paging", which === "Comic");
    studio.setPreview(null);
    view.showPush(0, null);
    // The others in the scene stay in sight while someone is posed among them.
    view.extras.visible = which === "Story" || which === "Pose";
    tools.replaceChildren(panels[which]);
    panels[which].dispatchEvent(new Event("shown"));
    showTabs();
  };
  const showTabs = () => tabs.replaceChildren(...(Object.keys(panels) as (keyof typeof panels)[]).map((p) => {
    const no = studio.body.fourLegged && forPeople.includes(p);
    return h("button", { "aria-current": p === now ? "page" : undefined, disabled: no, title: no ? "Works with a person on the stage" : undefined, onclick: () => open(p) }, p);
  }));
  open("Pose");
  studio.on("character", () => {
    if (studio.body.fourLegged && forPeople.includes(now)) open("Pose");
    else showTabs();
  });

  studio.on("motion", () => { name.textContent = studio.shown.name; });
  name.textContent = studio.shown.name;
  let hide = 0;
  studio.on("message", () => {
    note.textContent = studio.message!.text;
    note.classList.toggle("bad", studio.message!.bad);
    note.hidden = false;
    clearTimeout(hide);
    hide = window.setTimeout(() => { note.hidden = true; }, studio.message!.bad ? 9000 : 4500);
  });
  await studio.attempt(async () => { await studio.loadSaved(); await board.load(); });
  acceptDrops(importer, studio);

  addEventListener("keydown", (e) => {
    const typing = (e.target as HTMLElement).closest("input:not([type=checkbox]):not([type=range]), select, textarea");
    // Escape closes an open menu first, and only then lets go of the joint.
    if (typing || (e.key === "Escape" && document.querySelector(":popover-open"))) return;
    const act: Record<string, () => void> = {
      " ": () => studio.setPlaying(!studio.playing),
      ArrowLeft: () => studio.step(e.shiftKey ? -10 : -1),
      ArrowRight: () => studio.step(e.shiftKey ? 10 : 1),
      Home: () => studio.seek(0),
      End: () => studio.seek(studio.last),
      k: () => timeline.keySelected(),
      Delete: () => timeline.dropKeys(),
      Escape: () => studio.select(-1),
      e: () => { view.setMode("rotate"); dispatchEvent(new Event("limber-mode")); },
      w: () => { view.setMode("translate"); dispatchEvent(new Event("limber-mode")); },
    };
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      if (e.shiftKey) studio.redo();
      else studio.undo();
      return;
    }
    if ((e.target as HTMLElement).matches("input[type=range]") && e.key.startsWith("Arrow")) return;
    const run = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!run) return;
    e.preventDefault();
    run();
  });
  if (import.meta.env.DEV) Object.assign(window, { limber: { studio, view, board, importer } });
}

start().catch((error: unknown) => {
  console.error(error);
  app.replaceChildren(h("p", { class: "fatal" }, `Limber could not start. ${error instanceof Error ? error.message : String(error)}`));
});
