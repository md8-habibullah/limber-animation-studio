import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/bangers/latin-400.css";
import "@fontsource/comic-neue/latin-700.css";
import "@fontsource/comic-neue/latin-700-italic.css";
import "./style.css";
import type { CommandName } from "./commands/list";
import { canOpen } from "./core/bundle";
import { PART_MISSING } from "./core/import";
import { Library } from "./core/library";
import { Store } from "./core/store";
import { builtIn, LIBRARY } from "./ui/characters";
import { askName, chooseFiles, h } from "./ui/dom";
import { animalPanel } from "./ui/animals";
import { comicPanel } from "./ui/comic";
import { directorPanel, spritePanel, weaponPanel } from "./ui/labs";
import { exportButton, projectButton } from "./ui/files";
import { acceptDrops, Importer } from "./ui/importer";
import { joinPanel, shapePanel } from "./ui/edit";
import { listenForKeys, searchAll, showKeys, tip } from "./ui/keys";
import { fallPanel, libraryPanel, posePanel, weightPanel } from "./ui/panels";
import { Bridge, isHidden } from "./ui/bridge";
import { aiButton, showConnect, workBar } from "./ui/connect";
import { Desk } from "./ui/desk";
import { Hands } from "./ui/hands";
import { Board, Scene } from "./ui/scene";
import { storyPanel } from "./ui/story";
import { Studio } from "./ui/studio";
import { Timeline } from "./ui/timeline";
import { viewButton, Viewport } from "./ui/viewport";

const app = document.getElementById("app")!;
const MANUAL = "https://github.com/md8-habibullah/limber-animation-studio/tree/main/docs/manual";

// Rarely used parts load when they are needed. After an update, a page that is still open asks for parts that are gone.
addEventListener("vite:preloadError", (e) => {
  const error = (e as Event & { payload: Error }).payload;
  error.name = PART_MISSING;
  error.message = "Limber could not load a part of itself. It was updated while this page was open, or its program has ended. Save your work as a project, then load this page again.";
});

async function start(): Promise<void> {
  const [library, store, character] = await Promise.all([Library.load(LIBRARY), Store.open(), builtIn("mannequin", "Mannequin"),
    ...[400, 500, 600].map((weight) => document.fonts.load(`${weight} 13px Barlow`))]);
  const studio = new Studio(library, store, character, "Walk_Loop");
  const board = new Board(studio);
  const importer = new Importer(studio, board);
  const save = () => void studio.attempt(async () => {
    const as = await askName("Name for this animation", studio.shown.name);
    if (as) await studio.save(as);
  });
  const stage = h("main", { class: "stage", "aria-label": "Character view" });
  const note = h("p", { class: "note", role: "status", hidden: true });
  const tools = h("aside", { class: "panel tools", "aria-label": "Tools" });
  const tabs = h("nav", { class: "tabs", "aria-label": "Tools" });
  const name = h("span", { class: "title" });
  const header = h("div", { class: "holder" });
  const ai = h("div", {});
  app.append(
    h("header", { class: "top" }, h("strong", { class: "brand" }, "Limber"), tabs, h("span", { class: "gap" }),
      h("button", { class: "find-button", title: "Find any command, animation or character", onclick: () => desk.press("search_commands") }, "Find", h("kbd", {}, "Ctrl K")), ai,
      h("button", { title: tip("save", "Keep what is on the stage in My animations"), onclick: () => save() }, "Save"), header),
    libraryPanel(studio, importer), stage, tools);
  const view = new Viewport(stage, studio);
  stage.append(name, note, viewButton(view));
  const hands = new Hands(studio);
  const scene = new Scene();
  view.extras.add(scene.group);
  const room = { studio, view, board, scene, hands, importer, hidden: isHidden };
  const desk = new Desk(room);
  const bridge = new Bridge(desk, room);
  stage.append(workBar(bridge, studio));
  const timeline = new Timeline(studio);
  app.append(timeline.element);

  ai.replaceWith(aiButton(bridge, () => desk.press("connect_ai")));
  header.replaceWith(projectButton(studio, board), exportButton(studio, view));
  const panels = { Pose: posePanel(studio, view, desk), Shape: shapePanel(studio), Weight: weightPanel(studio), Join: joinPanel(studio), Fall: fallPanel(studio, view), Weapons: weaponPanel(studio, view, hands), Direct: directorPanel(studio, view), Sprites: spritePanel(studio, view), Animals: animalPanel(studio), Story: storyPanel(studio, view, board, scene, hands), Comic: comicPanel(studio, stage, board) };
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

  /** The tab where a person does what this command does. */
  const TAB: Partial<Record<CommandName, keyof typeof panels>> = {
    pose: "Pose", edit_layer: "Pose", reshape: "Shape", save_directions: "Shape", add_weight: "Weight", join: "Join", fall: "Fall", hold: "Weapons", walk_path: "Direct",
    make_sprites: "Sprites", make_animal: "Animals", make_shot: "Story", save_storyboard: "Story", make_comic: "Comic",
  };
  const forFiles = (box: string) => () => document.getElementById(box)!.showPopover();
  const byHand: Partial<Record<CommandName, () => void>> = {
    ...Object.fromEntries(Object.entries(TAB).map(([n, tab]) => [n, () => { if (tab !== now && !(studio.body.fourLegged && forPeople.includes(tab))) open(tab); }])),
    play: () => studio.setPlaying(!studio.playing),
    mirror: () => void studio.attempt(async () => { await desk.run("mirror", {}, { by: null }); studio.say("Swapped left and right."); }),
    undo: () => studio.undo(),
    redo: () => studio.redo(),
    save,
    export: forFiles("export-box"),
    import_files: () => void studio.attempt(async () => { const files = await chooseFiles(canOpen, true); if (files.length) await importer.bringFiles(files, null); }),
    open_project: () => void studio.attempt(async () => { const files = await chooseFiles(".limber", false); if (files.length) await importer.bringFiles(files, null); }),
    frame_back: () => studio.step(-1),
    frame_on: () => studio.step(1),
    ten_back: () => studio.step(-10),
    ten_on: () => studio.step(10),
    first_frame: () => studio.seek(0),
    last_frame: () => studio.seek(studio.last),
    key_before: () => timeline.goToKey(-1),
    key_after: () => timeline.goToKey(1),
    key_joint: () => timeline.keySelected(),
    delete_key: () => timeline.dropKeys(),
    let_go: () => studio.select(-1),
    view_front: () => view.lookFromSide("front"),
    view_side: () => view.lookFromSide("side"),
    view_top: () => view.lookFromSide("top"),
    look_at_it: () => view.lookFromSide("start"),
    show_keys: showKeys,
    search_commands: () => searchAll(desk, studio, (n) => TAB[n] ?? null),
    connect_ai: () => showConnect(bridge, studio),
    open_manual: () => window.open(MANUAL, "_blank", "noopener"),
  };
  for (const [name, run] of Object.entries(byHand)) desk.byHand.set(name as CommandName, run);
  listenForKeys(desk, app);
  bridge.begin();
  if (import.meta.env.DEV) Object.assign(window, { limber: { studio, view, board, importer, scene, hands, desk, bridge } });
}

start().catch((error: unknown) => {
  console.error(error);
  app.replaceChildren(h("p", { class: "fatal" }, `Limber could not start. ${error instanceof Error ? error.message : String(error)}`));
});
