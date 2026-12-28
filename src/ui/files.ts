import { check, chooseFiles, h, percent, pick, slider } from "./dom";
import { cut, type Motion } from "../core/motion";
import type { NameStyle } from "../core/names";
import { type Format, FORMATS, isBare, isPicture, PATTERN_WORDS, type Target, TARGET_IDS, type TargetId, TARGETS } from "../labs/targets";
import { filmFile, type Given, modelFiles, openProject, packed, type PackSet, projectFile, setFor } from "./give";
import { tip } from "./keys";
import { askFolder, askPlace, canKeepPlace, canUseFolder, type Place, placeAt, saveFile } from "./computer";
import type { Hands } from "./hands";
import type { Media } from "./media";
import type { Board } from "./scene";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

/** What was chosen last for each program, so it is asked only once. */
const KEPT = "limber.export";
type Kept = { target?: TargetId; folder?: boolean; sets?: Partial<Record<TargetId, Partial<PackSet> & { format?: Format; width?: number; times?: number }>> };
const kept = (): Kept => { try { return JSON.parse(localStorage.getItem(KEPT) ?? "{}") as Kept; } catch { return {}; } };

const NAME_LABELS: Record<NameStyle, string> = {
  own: "As they are here", unreal: "As in Unreal Engine", unity: "As in Unity", godot: "As in Godot", mixamo: "As in Mixamo", vrm: "As in VRM",
};

export function exportButton(studio: Studio, view: Viewport, media: Media): HTMLElement {
  const old = kept();
  let target: TargetId | "" = old.target && old.target in TARGETS ? old.target : "";
  let what = "stage";
  let part: [number, number] | null = null;
  /** The animation the part was chosen of. It says nothing about another one. */
  let partOf: Motion | null = null;
  let folded = true;
  const box = h("div", { class: "popover", id: "export-box" });
  box.popover = "auto";
  /** The best choice for this program, with what the person changed before. */
  const settings = () => {
    const to = target || "other";
    const mine = old.sets?.[to] ?? {};
    const t: Target = TARGETS[to];
    const format: Format = mine.format && t.formats.includes(mine.format) ? mine.format : t.formats[0]!;
    const best = setFor(studio, to);
    const names = isBare(format) ? (format === "vrma" ? "vrm" : "own") : studio.character.own ? (mine.names ?? best.names) : "own";
    return { ...best, width: 1280, times: 1, ...mine, target: to, format, names, mesh: !isBare(format) && (mine.mesh ?? true), pattern: mine.pattern || undefined };
  };
  const change = (now: Partial<ReturnType<typeof settings>>) => {
    const to = target || "other";
    old.sets = { ...old.sets, [to]: { ...old.sets?.[to], ...now } };
    keep();
    show();
  };
  const keep = () => { try { localStorage.setItem(KEPT, JSON.stringify(old)); } catch { /* A full or closed store only means it is asked again. */ } };

  const go = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
    go.disabled = true;
    try {
      const name = await save();
      if (!name) return;
      box.hidePopover();
      studio.say(`Exported ${name}.`);
    } finally {
      go.disabled = false;
      go.textContent = "Export file";
    }
  }) }, "Export file");
  const progress = (word: string) => (done: number) => { go.textContent = `${word}, ${percent(done)}`; };
  const chosen = (): Motion[] => {
    if (what === "stage") { const m = studio.baked(); return [part ? cut(m, ...part) : m]; }
    if (what === "mine") return studio.saved.map((s) => studio.savedMotion(s));
    return studio.library.index.clips.filter((c) => c.category === what).map((c) => studio.libraryMotion(c.id));
  };

  /** Whether several files come out, which can go into a folder as they are. */
  const several = () => { const set = settings(); return !isPicture(set.format) && Boolean(set.helper || (what !== "stage" && (set.each || isBare(set.format)))); };
  const save = async (): Promise<string | null> => {
    const set = settings();
    // Asked first, since a browser opens this window only right after a click.
    const into = several() && old.folder && canUseFolder ? await askFolder(target) : undefined;
    if (into === null) return null;
    let made: Given;
    if (isPicture(set.format)) made = await filmFile(studio, view, set.format, set, { progress: progress("Drawing"), media, ...(part && { part }) });
    else {
      const motions = chosen();
      if (!motions.length) throw new Error("There is nothing in My animations yet.");
      const pack = await modelFiles(studio, what === "stage" ? motions[0]!.name : what === "mine" ? "My animations" : what, motions, set as PackSet, { progress: progress("Writing") });
      if (into) {
        const where = await into(pack.name, pack.files);
        if (pack.wrong.length) throw new Error(`Saved in ${where}, but it does not match when it is opened again. ${pack.wrong[0]}`);
        return `${pack.what} to ${where}`;
      }
      made = await packed(pack);
    }
    const as = await saveFile(made.data, made.name);
    if (!as) return null;
    if (made.wrong.length) throw new Error(`Saved ${as}, but it does not match when it is opened again. ${made.wrong[0]}`);
    return `${made.what} as ${as}`;
  };
  const more = h("div", { class: "tool-part" });
  /** Puts new choices in, and leaves whoever goes through them by keyboard where they were. */
  const fill = (...parts: (HTMLElement | null | undefined | false)[]) => {
    const all = () => [...more.querySelectorAll<HTMLElement>("select, input, summary")];
    const at = all().indexOf(document.activeElement as HTMLElement);
    more.replaceChildren(h("div", { class: "tool-part" }, ...parts));
    if (at >= 0) all()[Math.min(at, all().length - 1)]?.focus();
  };
  const frameBox = (label: string, at: 0 | 1) => {
    const input = h("input", { type: "number", min: "0", max: String(studio.last), value: String(part?.[at] ?? (at ? studio.last : 0)), onchange: () => {
      const now: [number, number] = [...(part ?? [0, studio.last])];
      now[at] = Math.min(studio.last, Math.max(0, Math.round(input.valueAsNumber || 0)));
      part = now[0] === 0 && now[1] === studio.last ? null : now[0] <= now[1] ? now : [now[1], now[0]];
      partOf = studio.motion;
      show();
    } });
    return h("label", { class: "pick" }, h("span", {}, label), input);
  };
  const show = () => {
    go.hidden = !target;
    if (!target) return fill();
    const t: Target = TARGETS[target];
    const set = settings();
    const picture = isPicture(set.format);
    if (part && (partOf !== studio.motion || part[1] > studio.last)) part = null;
    const many = !picture && what !== "stage";
    const format = t.formats.length > 1 && pick("Format", t.formats.map((f) => [f, FORMATS[f]] as const), set.format, (format) => change({ format }));
    const frames = (picture || what === "stage") && h("div", { class: "inline" }, frameBox("First frame", 0), frameBox("Last frame", 1));
    if (picture) return fill(format,
      pick("Width", [["640", "640 pixels"], ["1280", "1280 pixels"], ["1920", "1920 pixels"], ["2560", "2560 pixels"], ["3840", "3840 pixels"]], String(set.width), (v) => change({ width: Number(v) })),
      set.format !== "png" && slider({ label: "Plays", min: 1, max: 10, step: 1, value: set.times, show: (v) => (v === 1 ? "once" : `${v} times`), onset: (times) => change({ times }) }), frames,
      h("p", { class: "hint" }, set.format === "png" ? "One picture a frame, with a clear background." : `Filmed from where the view is now${media.sound && !media.muted ? ", with the sound of the timeline" : ""}.`));
    const pattern = h("input", { type: "text", value: old.sets?.[target]?.pattern ?? "", placeholder: many && set.each ? t.pattern : "{name}", maxLength: 100, title: `You can use ${PATTERN_WORDS.map((w) => `{${w}}`).join(", ")}`, onchange: () => change({ pattern: pattern.value.trim() }) });
    fill(
      pick("What", [["stage", "The animation on the stage"], ["mine", `All of My animations (${studio.saved.length})`],
        ...(studio.body.fourLegged ? [] : [...new Set(studio.library.index.clips.map((c) => c.category))].map((c) => [c, `Library: ${c}`] as const))], what, (v) => { what = v; part = null; show(); }),
      isBare(set.format) ? h("p", { class: "hint" }, "This kind of file holds the skeleton and its animation, and no body.") : check("Include the character", set.mesh, (mesh) => change({ mesh }), "Off: the skeleton and animation alone, for a project that has the character already"),
      check("Keep it on the spot", set.still, (still) => change({ still }), "Takes the travel out, for games that move the character themselves"),
      t.helper && check("Add a script that sets it up there", set.helper, (helper) => change({ helper }), t.helper.about),
      h("details", { open: !folded, ontoggle: (e: Event) => { folded = !(e.target as HTMLDetailsElement).open; } }, h("summary", {}, "More choices"), h("div", { class: "tool-part" }, format,
        !isBare(set.format) && (studio.character.own ? pick("Joint names", (["own", "unreal", "unity", "godot", "mixamo"] as const).map((n) => [n, NAME_LABELS[n]] as const), set.names, (names) => change({ names })) : h("p", { class: "hint" }, "This character came from a file, so its joints keep the names they have there.")),
        frames, many && !isBare(set.format) && check("A file for each animation", set.each, (each) => change({ each }), "Off: all of them in one file"),
        h("label", { class: "pick" }, h("span", {}, "File name"), pattern))),
      several() && canUseFolder && check("Put the files straight into a folder", Boolean(old.folder), (folder) => { old.folder = folder; keep(); show(); }, "Such as the Assets folder of your project. Off: you get a ZIP"),
      h("p", { class: "hint" }, several() ? `You get a ${old.folder && canUseFolder ? "folder" : "ZIP"}. "Read me first.txt" in it says what to do in ${t.label}.` : t.steps[0] ?? ""));
  };
  const where = h("select", { onchange: () => { target = where.value as TargetId; old.target = target; keep(); show(); } },
    target ? null : h("option", { value: "", selected: true, disabled: true }, "Choose a program"),
    TARGET_IDS.map((id) => h("option", { value: id, selected: id === target }, TARGETS[id].label)));
  box.append(h("h2", {}, "Export"), h("label", { class: "pick" }, h("span", {}, "Where is it going?"), where), more, go);
  box.addEventListener("beforetoggle", show);
  show();
  const button = h("button", { class: "primary", title: tip("export", "Save it as a file for other programs") }, "Export");
  button.popoverTargetElement = box;
  return h("div", { class: "holder" }, button, box);
}

/** The project file: everything in Limber in one file, which can be saved to again. */
export class ProjectFile {
  private place: Place | null = null;
  private savedAt = 0;
  /** The name of the file, without its ending. A browser that only downloads never asks for one. */
  called = "project";
  /** Told when the file or the time of the last save changes. */
  onchange: () => void = () => {};
  constructor(private readonly studio: Studio, private readonly board: Board, private readonly hands: Hands, private readonly media: Media) {}
  get about(): string {
    if (!this.place) return "Not saved as a file yet.";
    if (!this.savedAt) return `${this.place.name} is open.`;
    return `${this.place.name}, saved at ${new Date(this.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`;
  }
  get name(): string | null { return this.place?.name ?? null; }
  get show(): (() => void) | null { return this.place?.show ?? null; }

  async save(elsewhere = false): Promise<boolean> {
    const { studio } = this;
    if (!canKeepPlace) {
      await saveFile(await projectFile(studio, this.media), `${this.called}.limber`);
      studio.say(`Saved ${this.called}.limber.`);
      return true;
    }
    const place = (!elsewhere && this.place) || await askPlace(this.place?.name ?? `${this.called}.limber`, "Limber project");
    if (!place) return false;
    await place.write(await projectFile(studio, this.media));
    this.place = place;
    this.savedAt = Date.now();
    this.onchange();
    studio.say(`Saved ${place.name}.`);
    return true;
  }
  async open(file: File, path: string | null = null): Promise<void> {
    const kept = await openProject(this.studio, this.board, this.hands, this.media, file);
    this.place = path === null ? null : placeAt(path);
    this.called = file.name.replace(/\.limber$/i, "") || "project";
    this.savedAt = 0;
    this.onchange();
    this.studio.say(`Opened ${file.name}. ${kept || "What was already in Limber is still here too."}`);
  }
}

export function projectButton(studio: Studio, project: ProjectFile, open: () => void): HTMLElement {
  const box = h("div", { class: "popover", id: "project-box" });
  box.popover = "auto";
  const now = h("p", { class: "now" });
  const name = h("input", { type: "text", title: "What the project file is called", onchange: () => { name.value = project.called = name.value.replace(/[\\/:*?"<>|\s]+/g, " ").trim() || "project"; } });
  const save = h("button", { class: "primary", title: tip("save_project"), onclick: () => void studio.attempt(async () => { if (await project.save()) box.hidePopover(); }) }, "Save project");
  const other = h("button", { onclick: () => void studio.attempt(async () => { if (await project.save(true)) box.hidePopover(); }) }, "Save as another file");
  const show = h("button", { onclick: () => project.show?.() }, "Show it in its folder");
  box.append(h("h2", {}, "Project file"), now,
    h("p", { class: "hint" }, "Everything you made: the stage with its layers, My animations, characters, shots and comic pages. Limber stores your work by itself. A file is for a safe copy, or for another computer."),
    canKeepPlace ? "" : h("label", { class: "pick" }, h("span", {}, "File name"), name),
    h("div", { class: "buttons" }, save, other, show, h("button", { title: tip("open_project"), onclick: () => { box.hidePopover(); open(); } }, "Open project")));
  const refresh = () => { now.textContent = project.about; name.value = project.called; other.hidden = show.hidden = !project.name; if (!project.show) show.hidden = true; };
  box.addEventListener("beforetoggle", refresh);
  refresh();
  const button = h("button", {}, "Project");
  button.popoverTargetElement = box;
  return h("div", { class: "holder" }, button, box);
}
/** Asks for a project file, or for files to bring in. */
export const chooseProject = async (): Promise<File | null> => (await chooseFiles(".limber", false))[0] ?? null;
