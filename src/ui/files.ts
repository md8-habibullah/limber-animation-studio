import { check, filesButton, h, percent, pick, slider } from "./dom";
import { filmFile, type Format, type Given, modelFile, openProject, projectFile } from "./give";
import { tip } from "./keys";
import { saveFile } from "./photo";
import type { Board } from "./scene";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

export function exportButton(studio: Studio, view: Viewport): HTMLElement {
  const set = { format: "fbx" as Format, what: "stage", mesh: true, still: false, width: 1280, times: 1 };
  const box = h("div", { class: "popover", id: "export-box" });
  box.popover = "auto";
  const go = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
    go.disabled = true;
    try {
      const name = await save();
      box.hidePopover();
      studio.say(`Exported ${name}.`);
    } finally {
      go.disabled = false;
      go.textContent = "Export file";
    }
  }) }, "Export file");
  const progress = (done: number) => { go.textContent = `Drawing, ${percent(done)}`; };

  const save = async (): Promise<string> => {
    let made: Given;
    if (set.format === "webm" || set.format === "png") made = await filmFile(studio, view, set.format, set, { progress });
    else {
      const clips = studio.library.index.clips.filter((c) => c.category === set.what);
      const motions = set.what === "stage" ? [studio.baked()] : set.what === "mine" ? studio.saved.map((s) => studio.savedMotion(s)) : clips.map((c) => studio.libraryMotion(c.id));
      if (!motions.length) throw new Error("There is nothing in My animations yet.");
      made = await modelFile(studio, set.format, set.what === "stage" ? motions[0]!.name : set.what === "mine" ? "My animations" : set.what, motions, set);
    }
    saveFile(made.data, made.name);
    if (made.wrong.length) throw new Error(`Saved ${made.name}, but it does not match when it is opened again. ${made.wrong[0]}`);
    return `${made.what} as ${made.name}`;
  };
  const more = h("div", { class: "tool-part" });
  const show = () => {
    const picture = set.format === "webm" || set.format === "png";
    more.replaceChildren(...(picture ? [
      pick("Width", [["640", "640 pixels"], ["1280", "1280 pixels"], ["1920", "1920 pixels"], ["2560", "2560 pixels"]], String(set.width), (v) => { set.width = Number(v); }),
      ...(set.format === "webm" ? [slider({ label: "Plays", min: 1, max: 10, step: 1, value: set.times, show: (v) => (v === 1 ? "once" : `${v} times`), onmove: (v) => { set.times = v; } })] : []),
      h("p", { class: "hint" }, set.format === "webm" ? "Filmed from where the view is now." : "One picture a frame, with a clear background."),
    ] : [
      pick("What", [["stage", "The animation on the stage"], ["mine", `All of My animations (${studio.saved.length})`],
        ...(studio.body.fourLegged ? [] : [...new Set(studio.library.index.clips.map((c) => c.category))].map((c) => [c, `Library: ${c}`] as const))], set.what, (v) => { set.what = v; }),
      check("Include the character", set.mesh, (on) => { set.mesh = on; }, "Off: the skeleton and animation alone"),
      check("Keep it on the spot", set.still, (on) => { set.still = on; }, "Takes the travel out"),
    ]));
  };
  box.append(h("h2", {}, "Export"),
    pick("Format", [["fbx", "FBX, for Unreal, Unity, Blender and Maya"], ["glb", "GLB, for Godot, Blender and the web"], ["webm", "WebM video"], ["png", "PNG pictures"]], set.format, (v) => { set.format = v; show(); }), more, go);
  box.addEventListener("beforetoggle", show);
  show();
  const button = h("button", { class: "primary", title: tip("export", "Save it as a file for other programs") }, "Export");
  button.popoverTargetElement = box;
  return h("div", { class: "holder" }, button, box);
}

export function projectButton(studio: Studio, board: Board): HTMLElement {
  const box = h("div", { class: "popover", id: "project-box" });
  box.popover = "auto";
  box.append(h("h2", {}, "Project file"),
    h("p", { class: "hint" }, "Everything you made in this browser: the stage with its layers, My animations, imported characters, shots and comic pages. Keep a copy, or carry it to another computer."),
    h("div", { class: "buttons" },
      h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
        saveFile(await projectFile(studio), "project.limber");
        box.hidePopover();
        studio.say("Saved project.limber.");
      }) }, "Save project file"),
      filesButton("Open project file", ([file]) => void studio.attempt(async () => {
        await openProject(studio, board, file!);
        box.hidePopover();
        studio.say(`Opened ${file!.name}. What was already in this browser is still here too.`);
      }), { accept: ".limber" })));
  const button = h("button", {}, "Project");
  button.popoverTargetElement = box;
  return h("div", { class: "holder" }, button, box);
}
