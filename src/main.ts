import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/bangers/latin-400.css";
import "@fontsource/comic-neue/latin-700.css";
import "@fontsource/comic-neue/latin-700-italic.css";
import "./style.css";
import type { Opened } from "../desktop/said";
import { type CommandName, infoOf } from "./commands/list";
import { canOpen } from "./core/bundle";
import { PART_MISSING } from "./core/import";
import { Library } from "./core/library";
import { Store } from "./core/store";
import { builtIn, LIBRARY, painted } from "./ui/characters";
import { askName, chooseFiles, h } from "./ui/dom";
import { showAbout } from "./ui/about";
import { openProject as openProjectFile } from "./ui/give";
import { animalPanel } from "./ui/animals";
import { comicPanel } from "./ui/comic";
import { directorPanel, spritePanel, weaponPanel } from "./ui/labs";
import { desktop, fileAt, placeOf } from "./ui/computer";
import { chooseProject, exportButton, ProjectFile, projectButton } from "./ui/files";
import { acceptDrops, Importer } from "./ui/importer";
import { videoPanel } from "./ui/video";
import { betweenPanel, cleanUp, keepTween } from "./ui/tweens";
import { joinPanel, shapePanel } from "./ui/edit";
import { listenForKeys, searchAll, showKeys, tip } from "./ui/keys";
import { fallPanel, posePanel, weightPanel } from "./ui/panels";
import { libraryPanel } from "./ui/library";
import { Bridge, fromAi, isHidden } from "./ui/bridge";
import { aiButton, showConnect, workBar } from "./ui/connect";
import { Desk } from "./ui/desk";
import { arrangePanels, BUILT_IN_SPACES, Dock, dropSpace, isShown, movePanel, newSpace, openSpace, spaces, toolHere } from "./ui/dock";
import { Hands } from "./ui/hands";
import { blinkBySelf, facePanel, speakWith } from "./ui/faces";
import { type Card, CARDS, firstSteps, Guide, tour } from "./ui/guide";
import { helpHere, openHelp } from "./ui/help";
import { keepWay, showWelcome, wayNow } from "./ui/welcome";
import { showHints } from "./ui/hints";
import { type Icon, icon } from "./ui/icons";
import { jointsPanel, maskSign } from "./ui/joints";
import { Keeper } from "./ui/keeper";
import { Media } from "./ui/media";
import { showMenu } from "./ui/menu";
import { showPreferences } from "./ui/preferences";
import { Board, Scene } from "./ui/scene";
import { neverSet, onSettings, type PanelId, set, settings } from "./ui/settings";
import { storyPanel } from "./ui/story";
import { Studio } from "./ui/studio";
import { keepPaint, surfacePanel } from "./ui/surface";
import { Timeline } from "./ui/timeline";
import { viewButton } from "./ui/viewmenu";
import { Viewport } from "./ui/viewport";
import { useKeys } from "./commands/keys";
import { mirrorOf, newAnimation, restOf } from "./ui/picking";
import { savePose } from "./ui/poses";

const app = document.getElementById("app")!;

// Rarely used parts load when they are needed. After an update, a page that is still open asks for parts that are gone.
addEventListener("vite:preloadError", (e) => {
  const error = (e as Event & { payload: Error }).payload;
  error.name = PART_MISSING;
  error.message = "Limber could not load a part of itself. It was updated while this page was open, or its program has ended. Save your work as a project, then load this page again.";
});

async function start(): Promise<void> {
  const [library, store, plain] = await Promise.all([Library.load(LIBRARY), Store.open(), builtIn("mannequin", "Mannequin"),
    ...[400, 500, 600].map((weight) => document.fonts.load(`${weight} 13px Barlow`))]);
  const character = await painted(store, plain);
  // Somebody who worked with an earlier version knows their way around, and keeps every tool in sight.
  const newcomer = neverSet() && !(await store.stage()) && !(await store.all("motions")).length;
  if (neverSet()) set({ simple: !(await store.stage()) && !(await store.all("motions")).length });
  useKeys(settings().keyStyle, settings().keys);
  const studio = new Studio(library, store, character, "Walk_Loop");
  const board = new Board(studio);
  const importer = new Importer(studio);
  const save = () => void studio.attempt(async () => {
    const as = await askName("Name for this animation", studio.shown.name);
    if (as) await studio.save(as);
  });
  const stage = h("main", { class: "stage", "aria-label": "Character view", "data-help": "screen#the-view" });
  const note = h("p", { class: "note", role: "status", hidden: true });
  const name = h("span", { class: "title" });
  const holder = h("div", {});
  const ai = h("div", {});
  const spaceTabs = h("nav", { class: "tabs spaces", "aria-label": "Workspaces", "data-help": "screen#workspaces" });
  const back = h("button", { class: "quiet-button", onclick: () => studio.undo() }, "Undo");
  const again = h("button", { class: "quiet-button", onclick: () => studio.redo() }, "Redo");
  const simple = h("button", { title: "Hides what a beginner does not need, or shows everything", onclick: () => set({ simple: !settings().simple }) }, "Simple");
  const help = h("button", { title: "First steps, the manual and all keys" }, "Help");
  app.append(h("header", { class: "top" }, h("strong", { class: "brand" }, "Limber"), spaceTabs, h("span", { class: "gap" }), back, again,
    h("button", { class: "find-button", title: "Find any command, animation or character", onclick: () => desk.press("search_commands") }, "Find", h("kbd", {}, "Ctrl K")), help, simple, ai,
    h("button", { title: tip("save", "Keep what is on the stage in My animations"), onclick: () => save() }, "Save"), holder), stage);
  const view = new Viewport(stage, studio);
  const media = new Media(studio, stage);
  stage.append(name, note, viewButton(view, studio), maskSign(studio));
  const hands = new Hands(studio);
  const scene = new Scene();
  view.extras.add(scene.group);
  const room = { studio, view, board, scene, hands, importer, media, hidden: isHidden };
  const desk = new Desk(room);
  const bridge = new Bridge(desk, room);
  stage.append(workBar(bridge, studio));
  const timeline = new Timeline(studio, media);
  timeline.element.dataset.help = "timeline";
  keepPaint(studio);

  ai.replaceWith(aiButton(bridge, () => desk.press("connect_ai")));
  const project = new ProjectFile(studio, board, hands, media);
  const openProject = () => void studio.attempt(async () => { const file = await chooseProject(); if (file) await importer.bringFiles([file], null); });
  importer.onproject = async (blob, person) => {
    if (!person) { const kept = await openProjectFile(studio, board, hands, media, blob); if (kept) studio.say(kept); return; }
    const file = blob instanceof File ? blob : new File([blob], "project.limber");
    await project.open(file, await placeOf(file));
  };
  holder.replaceWith(projectButton(studio, project, openProject), exportButton(studio, view, media));

  // The tools -------------------------------------------------------------------------------------
  interface Tool { readonly panel: HTMLElement; readonly icon: Icon; readonly help: string; readonly about: string; /** It works with a person's arms and get-up animations. */ readonly people?: true }
  const tools = {
    Pose: { panel: posePanel(studio, view, desk), icon: "pose", help: "posing", about: "Turn and move joints, and layers" },
    Face: { panel: facePanel(studio, view, media), icon: "face", help: "faces", about: "Expressions, blinking, eyes and lips" },
    Video: { panel: videoPanel(studio, media), icon: "video", help: "video", about: "Animate from a film of a person", people: true },
    Between: { panel: betweenPanel(studio, view), icon: "between", help: "timeline#in-between-tools", about: "Poses between two keys, and timing" },
    Shape: { panel: shapePanel(studio), icon: "shape", help: "reshape#shape", about: "Speed, mood and direction of the whole animation" },
    Weight: { panel: weightPanel(studio), icon: "weight", help: "reshape#weight", about: "Weight, sliding feet, loops" },
    Join: { panel: joinPanel(studio), icon: "join", help: "reshape#join", about: "Several animations one after another" },
    Fall: { panel: fallPanel(studio, view), icon: "fall", help: "tools#fall", about: "Push over and let fall", people: true },
    Hold: { panel: weaponPanel(studio, view, hands), icon: "hold", help: "tools#hold", about: "Weapons and things in the hands", people: true },
    Direct: { panel: directorPanel(studio, view), icon: "direct", help: "tools#direct", about: "Steer the character with the keyboard", people: true },
    Surface: { panel: surfacePanel(studio), icon: "surface", help: "surface", about: "Colors and pictures" },
    Animals: { panel: animalPanel(studio), icon: "animals", help: "tools#animals", about: "Horse, deer, dog, cat and bear" },
    Sprites: { panel: spritePanel(studio, view), icon: "sprites", help: "tools#sprites", about: "Sprite sheets for 2D games" },
    Story: { panel: storyPanel(studio, view, board, scene, hands), icon: "story", help: "tools#story", about: "Scenes, shots and storyboards" },
    Comic: { panel: comicPanel(studio, stage, board), icon: "comic", help: "tools#comic", about: "Comic pages of your shots" },
  } as const satisfies Record<string, Tool>;
  importer.onvideo = (file) => { open("Video"); tools.Video.panel.dispatchEvent(new CustomEvent("video", { detail: file })); };
  tools.Face.panel.dispatchEvent(new CustomEvent("sounds", { detail: () => void timeline.askSound() }));
  type ToolName = keyof typeof tools;
  const NAMES = Object.keys(tools) as ToolName[];
  const infoFor = (t: ToolName): Tool => tools[t];
  let now: ToolName = "Pose";
  const guide = new Guide(stage);
  /** The panel whose steps are shown. */
  let how: PanelId | null = null;
  const cardFor = (id: PanelId): Card => {
    const names: Record<PanelId, string> = { tools: now, library: document.querySelector(".library [role=tab][aria-selected=true]")?.textContent ?? "Library", joints: "joints", time: timeline.sheetNow };
    return CARDS[names[id]] ?? CARDS.Pose!;
  };
  /** The card goes along to another tool or tab. */
  const goAlong = () => { if (how) guide.open(cardFor(how)); };
  const content = h("div", { class: "tool-body" });
  const rail = h("nav", { class: "rail", "aria-label": "Tools" });
  const toolPanel = h("aside", { class: "panel tools", "aria-label": "Tools" }, content, rail);
  const open = (which: ToolName, keep = true) => {
    tools[now].panel.dispatchEvent(new Event("left"));
    now = which;
    app.classList.toggle("paging", which === "Comic");
    studio.setPreview(null);
    view.showPush(0, null);
    // The others in the scene stay in sight while someone is posed among them.
    view.extras.visible = which === "Story" || which === "Pose" || which === "Face" || which === "Between";
    toolPanel.dataset.help = infoFor(which).help;
    content.replaceChildren(tools[which].panel);
    content.scrollTop = 0;
    tools[which].panel.dispatchEvent(new Event("shown"));
    showRail();
    if (how === "tools") goAlong();
    if (keep) arrangePanels({ tool: which, ...(!isShown("tools") && { right: ["tools"] as const }) });
  };
  const blocked = (t: ToolName) => studio.body.fourLegged && Boolean(infoFor(t).people);
  const showRail = () => rail.replaceChildren(...NAMES.map((t) => {
    const no = blocked(t);
    return h("button", { "aria-current": t === now ? "page" : undefined, disabled: no, title: no ? "Works with a person on the stage" : infoFor(t).about, "data-help": infoFor(t).help, onclick: () => open(t) }, icon(infoFor(t).icon), h("span", {}, t));
  }));
  studio.on("character", () => { if (blocked(now)) open("Pose"); else showRail(); });

  const dock = new Dock(app, { library: libraryPanel(studio, importer, () => timeline), joints: jointsPanel(studio), tools: toolPanel, time: timeline.element });
  const showSpaces = () => spaceTabs.replaceChildren(...spaces().map((s, n) => h("button", {
    "aria-current": s === settings().workspace ? "page" : undefined, title: n < 4 ? tip(`space_${n + 1}` as CommandName) : `Opens ${s}`, onclick: () => openSpace(s),
    oncontextmenu: (e: MouseEvent) => { e.preventDefault(); showMenu(e, [{ name: "Make a workspace like this one", run: () => { openSpace(s); void newSpace(); } }, !BUILT_IN_SPACES.includes(s) && { name: "Delete this workspace", run: () => dropSpace(s) }]); },
  }, s)), h("button", { class: "expert", title: "Keeps how the panels lie now as a workspace of your own", "aria-label": "New workspace", onclick: () => void newSpace() }, "+"));
  dock.onchange = () => { showSpaces(); view.redraw(); if (how && !isShown(how)) guide.close(); else goAlong(); };
  dock.onhow = (id) => { if (how === id) guide.close(); else { how = id; guide.open(cardFor(id)); } };
  guide.onchange = () => {
    if (!guide.shown || guide.shown.way) how = null;
    for (const frame of app.querySelectorAll<HTMLElement>("[data-panel]")) frame.querySelector(".how")!.setAttribute("aria-pressed", String(frame.dataset.panel === how));
  };
  // A tab is made anew when it is pressed, so this asks where the click came through.
  app.addEventListener("click", (e) => { if (e.composedPath().some((p) => p instanceof Element && p.matches(".library, .timeline"))) goAlong(); });
  const showAround = (at = 0) => { how = null; guide.open(tour(beginner), at); };
  const beginner = (at = 0) => { how = null; if (now !== "Pose" || !isShown("tools")) open("Pose"); guide.open(firstSteps(studio, view), at); };
  const howTo = (id: PanelId) => { how = id; guide.open(cardFor(id)); };
  /** The welcome. For somebody new, the character walks beside it. */
  const welcome = (fresh = false) => {
    guide.close();
    const moves = fresh && !studio.playing && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (fresh) keepWay("welcome");
    if (moves) studio.setPlaying(true);
    showWelcome([
      { icon: "eye", name: "Show me around", about: "Six short stops", run: showAround },
      { icon: "pose", name: "Make my first animation", about: "Limber shows you where to click. It takes about a minute.", run: beginner },
      { icon: "person", name: "Bring in my character", about: "From Mixamo, Blender, VRoid or a ZIP, with or without a skeleton", run: () => { openSpace("Setup"); howTo("library"); } },
      { icon: "video", name: "Start from a video", about: "Limber reads the movement of a person in it", run: () => { open("Video"); howTo("tools"); } },
    ], (skipped) => {
      keepWay("done");
      if (moves) { studio.setPlaying(false); studio.seek(0); }
      if (skipped && fresh) studio.say("You find the welcome and all steps under Help, at the top.");
    });
  };
  help.onclick = () => {
    const { left, bottom } = help.getBoundingClientRect();
    showMenu({ clientX: left, clientY: bottom + 6 }, [
      { name: "Welcome: ways to begin", run: () => welcome() },
      { name: "A look around", run: () => showAround() },
      { name: "Your first animation, step by step", run: () => beginner() },
      { name: `How to use ${now}`, run: () => { if (!isShown("tools")) movePanel("tools", "right"); howTo("tools"); } },
      "line",
      { name: "The manual", run: () => void openHelp() },
      { name: "Help for what is under the pointer", key: "open_manual", run: helpHere },
      { name: "All keys", key: "show_keys", run: showKeys },
    ]);
  };
  onSettings((was) => {
    const s = settings();
    if (was.keyStyle !== s.keyStyle || was.keys !== s.keys) useKeys(s.keyStyle, s.keys);
    if (was.simple !== s.simple) showSimple();
    if (was.workspace !== s.workspace) { const tool = toolHere() as ToolName | undefined; if (tool && tool in tools && !blocked(tool) && tool !== now) open(tool, false); }
    studio.emit("settings");
  });
  const showSimple = () => { app.classList.toggle("simple", settings().simple); simple.setAttribute("aria-pressed", String(settings().simple)); if (settings().simple && timeline.sheetNow !== "keys") timeline.open("keys"); };
  showSimple();
  showSpaces();
  const first = toolHere();
  open(first && first in tools && !blocked(first as ToolName) ? (first as ToolName) : "Pose", false);
  const showSteps = () => {
    const { undoStep, redoStep } = studio;
    back.disabled = !undoStep;
    again.disabled = !redoStep;
    back.title = undoStep ? tip("undo", `Take back "${undoStep.label}"`) : "Nothing to undo";
    again.title = redoStep ? tip("redo", `Do "${redoStep.label}" again`) : "Nothing to do again";
  };
  studio.on("history", showSteps);
  showSteps();

  const showName = () => {
    name.textContent = studio.shown.name;
    document.title = `${[project.name?.replace(/\.limber$/i, ""), studio.shown.name].filter(Boolean).join(", ")} in Limber`;
  };
  studio.on("motion", showName);
  project.onchange = showName;
  showName();
  let hide = 0;
  studio.on("message", () => {
    note.textContent = studio.message!.text;
    note.classList.toggle("bad", studio.message!.bad);
    note.hidden = false;
    clearTimeout(hide);
    hide = window.setTimeout(() => { note.hidden = true; }, studio.message!.bad ? 9000 : 4500);
  });
  await studio.attempt(async () => { await studio.loadSaved(); await board.load(); if (!isHidden) await media.load(); });
  acceptDrops(importer, studio);
  // An AI's work has a stage of its own. It comes on top of this one, so it can be undone.
  const keeper = isHidden ? null : new Keeper(studio, hands);
  if (keeper && await keeper.back() && location.hash === "#again") studio.say("Limber had to start again. This is how it was a moment ago.");
  if (location.hash === "#again") history.replaceState(null, "", location.pathname);
  // The earliest sign that the page closes gives the most time.
  for (const sign of ["beforeunload", "pagehide"]) addEventListener(sign, () => void keeper?.now());
  document.addEventListener("visibilitychange", () => { if (document.hidden) void keeper?.now(); });

  /** The tool where a person does what this command does. */
  const TAB: Partial<Record<CommandName, ToolName>> = {
    pose: "Pose", edit_layer: "Pose", set_face: "Face", look_at: "Face", animate_from_video: "Video", tween: "Between", shift_time: "Between", hold_frames: "Between", make_keys: "Between", reshape: "Shape", save_directions: "Shape", add_weight: "Weight", join: "Join", fall: "Fall", hold: "Hold", walk_path: "Direct",
    paint: "Surface", make_sprites: "Sprites", make_animal: "Animals", make_shot: "Story", save_storyboard: "Story", make_comic: "Comic",
  };
  const forFiles = (box: string) => () => document.getElementById(box)!.showPopover();
  const redraw = (job: () => void) => () => { job(); view.redraw(); studio.emit("settings"); };
  /** In Story the handles are on people and things of the scene. */
  const mode = (to: "rotate" | "translate" | "scale") => () => {
    if (now === "Story") { tools.Story.panel.dispatchEvent(new CustomEvent("mode", { detail: to })); return; }
    if (to !== "scale") { view.setMode(to, true); studio.emit("settings"); return; }
    if (!hands.size(view)) studio.say("Size works on things: what is in the hand, or a piece of a scene in Story. Joints keep their length.");
  };
  const toRest = (what: "rot" | "pos") => () => void studio.attempt(() => restOf(studio, what));
  const toward = (by: number) => () => void studio.attempt(() => keepTween(studio, "neighbor", by));
  const jointTo = (way: "up" | "down") => () => {
    const { bones } = studio.rig;
    const at = studio.selected;
    const next = at < 0 ? studio.body.need("pelvis") : way === "up" ? bones[at]!.parent : bones.findIndex((b) => b.parent === at);
    if (next >= 0) studio.select(next);
  };
  let hiddenPanels: ReturnType<typeof settings>["layouts"][string] | null = null;
  const only = () => {
    const { layouts, workspace } = settings();
    if (hiddenPanels && !(["library", "joints", "tools", "time"] as const).some(isShown)) { arrangePanels(hiddenPanels); hiddenPanels = null; return; }
    hiddenPanels = layouts[workspace] ?? null;
    if (!hiddenPanels) { arrangePanels({}); hiddenPanels = settings().layouts[workspace]!; }
    arrangePanels({ left: [], right: [], low: [] });
    studio.say(`${tip("only_view", "Only the character is shown. The same key brings the panels back")}.`);
  };
  const askNew = () => void studio.attempt(() => newAnimation(studio, settings().fps));
  const byHand: Partial<Record<CommandName, () => void>> = {
    ...Object.fromEntries(Object.entries(TAB).map(([n, tab]) => [n, () => { if (tab !== now && !blocked(tab)) open(tab); }])),
    play: () => studio.setPlaying(!studio.playing),
    mirror: () => void studio.attempt(async () => { await desk.run("mirror", {}, { by: null }); studio.say("Swapped left and right."); }),
    undo: () => studio.undo(),
    redo: () => studio.redo(),
    save,
    new_animation: askNew,
    use_on_part: () => studio.say("Right-click an animation in the library, then choose Use on a part of the body."),
    lay_out: () => { if (!isShown("time")) arrangePanels({ low: ["time"] }); timeline.open("strips"); },
    save_pose: () => void studio.attempt(async () => { const as = await askName("Name for this pose", "My pose"); if (as) { await savePose(studio, as); studio.say(`Kept the pose "${as}". It is in the library under Poses.`); } }),
    use_pose: () => studio.say("The poses you kept are in the library, under Poses."),
    blink: () => void studio.attempt(() => blinkBySelf(studio, 3.5)),
    speak: () => void studio.attempt(() => speakWith(studio, media)),
    clean_keys: () => void studio.attempt(() => { cleanUp(studio); }),
    export: forFiles("export-box"),
    import_files: () => void studio.attempt(async () => { const files = await chooseFiles(canOpen, true); if (files.length) await importer.bringFiles(files, null); }),
    open_project: openProject,
    save_project: () => void studio.attempt(async () => { await project.save(); }),
    frame_back: () => studio.step(-1),
    frame_on: () => studio.step(1),
    ten_back: () => studio.step(-10),
    ten_on: () => studio.step(10),
    first_frame: () => studio.seek(0),
    last_frame: () => studio.seek(studio.last),
    key_before: () => timeline.goToKey(-1),
    key_after: () => timeline.goToKey(1),
    play_from: () => studio.setRange([Math.round(studio.frame), studio.range?.[1] ?? studio.last]),
    play_to: () => studio.setRange([studio.range?.[0] ?? 0, Math.round(studio.frame)]),
    play_all: () => studio.setRange(null),
    time_keys: () => timeline.open("keys"),
    time_curves: () => timeline.open("curves"),
    time_strips: () => timeline.open("strips"),
    time_closer: () => timeline.zoomBy(0.7),
    time_farther: () => timeline.zoomBy(1 / 0.7),
    time_fit: () => timeline.fit(),
    cut_strip: () => { if (timeline.sheetNow === "strips") timeline.cutStrip(); else studio.say(tip("time_strips", "Open the strips of the timeline first")); },
    key_joint: () => timeline.keySelected(),
    key_pose: () => timeline.keySelected(true),
    delete_key: () => timeline.dropKeys(),
    toward_before: toward(-0.1),
    toward_after: toward(0.1),
    turn_joints: mode("rotate"),
    move_limbs: mode("translate"),
    size_thing: mode("scale"),
    rest_place: toRest("pos"),
    rest_turn: toRest("rot"),
    axis_x: () => view.typeAxis(0),
    axis_y: () => view.typeAxis(1),
    axis_z: () => view.typeAxis(2),
    joint_up: jointTo("up"),
    joint_down: jointTo("down"),
    other_side: () => studio.pickAll(mirrorOf(studio)),
    pick_box: () => view.pickWithBox(),
    pick_all: () => { if (!timeline.pickAll()) studio.pickAll(studio.mask?.joints ?? studio.rig.bones.keys()); },
    snap: () => { set({ snap: !settings().snap }); studio.say(settings().snap ? `Steps of ${settings().turnStep}° and ${settings().moveStep} cm.` : "No steps."); },
    own_or_world: () => { set({ space: settings().space === "own" ? "world" : "own" }); studio.say(settings().space === "own" ? "The handles go along the joint." : "The handles go along the world."); },
    four_views: () => view.setFour(!view.four),
    silhouette: redraw(() => { view.drawStyle = view.drawStyle === "dark" ? "full" : "dark"; }),
    ghosts: redraw(() => view.setGhosts(view.ghostGap ? 0 : 5)),
    trails: redraw(() => { view.showPath = !view.showPath; }),
    look_at_all: () => view.lookFromSide("start"),
    look_at_it: () => view.lookAtPicked(),
    only_view: only,
    ...Object.fromEntries(BUILT_IN_SPACES.map((s, n) => [`space_${n + 1}`, () => openSpace(s)])),
    mute: () => { if (media.sound) media.mute(); else studio.say("There is no sound yet. Right-click the timeline to add one."); },
    let_go: () => { if (!timeline.letGo()) studio.select(-1); },
    view_front: () => view.lookFromSide("front"),
    view_side: () => view.lookFromSide("side"),
    view_top: () => view.lookFromSide("top"),
    show_keys: showKeys,
    search_commands: () => searchAll(desk, studio, (n) => TAB[n] ?? null),
    about_limber: () => showAbout(studio),
    welcome: () => welcome(),
    preferences: showPreferences,
    simple: () => set({ simple: !settings().simple }),
    connect_ai: () => showConnect(bridge, studio),
    open_manual: helpHere,
  };
  for (const [name, run] of Object.entries(byHand)) desk.byHand.set(name as CommandName, run);
  // With keys picked on the timeline, copying is about them.
  for (const [name, own] of [["copy_pose", () => timeline.copyKeys()], ["paste_pose", () => timeline.pasteKeys()]] as const) { const pose = desk.byHand.get(name)!; desk.byHand.set(name, () => { if (!own()) pose(); }); }
  listenForKeys(desk, app);
  view.onmenu = (e, bone) => {
    if (bone >= 0 && !studio.picked.has(bone)) studio.select(bone);
    const press = (n: CommandName, title = infoOf(n).title) => ({ name: title, key: n, run: () => desk.press(n) });
    const has = studio.picked.size > 0;
    showMenu(e, [
      ...(has ? [press("key_joint"), press("delete_key"), press("rest_turn"), press("rest_place"), "line" as const, press("joint_up"), press("joint_down"), press("other_side"), press("look_at_it"), "line" as const] : [press("key_pose"), press("look_at_all"), press("pick_all"), "line" as const]),
      press("copy_pose"), press("paste_pose"), press("paste_flipped"), press("save_pose", "Keep this pose"), "line",
      press("view_front"), press("four_views"), press("silhouette"),
      studio.mask && { name: "Change the whole body again", run: () => studio.setMask("", null) },
    ]);
  };
  bridge.begin();
  document.body.dataset.ready = "yes";
  if (!isHidden) showHints();
  let opened = false;
  if (desktop) {
    const bring = ({ name, data, place }: Opened) => importer.bringFiles([fileAt(name, data, place)], null);
    desktop.onopen((file) => void bring(file));
    desktop.onclose(() => void (keeper?.now() ?? Promise.resolve()).finally(() => desktop!.ask("stored", null)));
    for (const file of await desktop.ask("ready", null)) { opened = true; await bring(file); }
  }
  // Somebody new is welcomed, and goes on at the same step after the page was loaded again. Whoever comes with a file, or whose AI app opened Limber, is asked the next time.
  const way = wayNow() ?? (newcomer ? { part: "welcome", step: 0 } as const : null);
  if (way && !isHidden && !fromAi && !opened) {
    if (way.part === "welcome") welcome(true);
    else if (way.part === "tour") showAround(way.step);
    else if (way.part === "first") beginner(way.step);
  } else if (way?.part === "welcome" && !isHidden) keepWay("welcome");
  if (import.meta.env.DEV) Object.assign(window, { limber: { studio, view, board, importer, scene, hands, desk, bridge, media, timeline, settings, set, open } });
}

start().catch((error: unknown) => {
  console.error(error);
  app.replaceChildren(h("p", { class: "fatal" }, `Limber could not start. ${error instanceof Error ? error.message : String(error)}`));
});
