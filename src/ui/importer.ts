import type { Mesh, Object3D } from "three";
import { baseOf, endingOf, type Piece, pieceOf, type Shelf, sortFiles } from "../core/bundle";
import { has, NeedsSkeleton, type Note, openModel, type ReadModel, readModel } from "../core/import";
import { NEEDED, skeletonKey } from "../core/match";
import type { Motion } from "../core/motion";
import type { SavedCharacter } from "../core/store";
import { dressed, fileOf, piecesOf, shownName } from "./characters";
import { ask, check, h, showBox } from "./dom";
import { openProject } from "./files";
import { pairBones } from "./matcher";
import { portraitOf } from "./portrait";
import { rigCharacter } from "./rigger";
import type { Board } from "./story";
import type { Studio } from "./studio";

/** What someone said they were bringing. Null when files were dropped, so the files themselves decide. */
export type Door = "rigged" | "unrigged" | "motions" | null;

interface Row {
  readonly name: string;
  readonly kind: "character" | "motions" | "waiting" | "failed";
  readonly notes: readonly Note[];
  /** Animations that went to My animations. */
  readonly added: readonly Motion[];
  /** Animations it still holds. */
  readonly more: number;
  readonly character?: SavedCharacter;
}
/** What one round of bringing in files knows so far. */
interface Batch { readonly alone: boolean; readonly refused: Set<string>; readonly seen: Map<string, string>; order: number }

/** Best first, for a pack that holds the same model in several kinds of file. */
const BEST = ["glb", "gltf", "vrm", "fbx", "dae", "usdz", "usdc", "usda", "usd", "obj"];
/** A character with more than this many animations keeps them until it is asked for them. */
const FEW = 5;
const HOW: Record<ReadModel["how"], string> = {
  file: "The file itself says which bone is which.",
  names: "matched by their names.",
  shape: "with names Limber does not know. They were matched by the shape of the body, so look at it in an animation.",
  given: "paired the way you said.",
};
const breathe = () => new Promise<void>((ok) => setTimeout(ok));
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sizeOf = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

function pointsOf(model: Object3D): string {
  let [meshes, points] = [0, 0];
  model.traverse((o) => { const m = o as Mesh; if (m.isMesh) { meshes++; points += m.geometry.getAttribute("position")?.count ?? 0; } });
  return `${meshes} ${points}`;
}

/** Brings characters and animations in from files, folders and ZIPs, and asks only what the files do not say. */
export class Importer {
  private last: Promise<void> = Promise.resolve();
  constructor(private readonly studio: Studio, private readonly board: Board) {}

  /** Runs one thing after another, so two boxes never ask at once. */
  private alone(job: () => Promise<void>): Promise<void> {
    return (this.last = this.last.then(() => this.studio.attempt(job)));
  }
  bringFiles(files: readonly File[], door: Door): Promise<void> {
    return this.bring(files.map((f) => pieceOf(f.webkitRelativePath || f.name, f)), door);
  }
  bring(files: readonly Piece[], door: Door): Promise<void> {
    return this.alone(() => this.run(files, door));
  }

  private async run(files: readonly Piece[], door: Door): Promise<void> {
    const { studio } = this;
    const shelf = await sortFiles(files);
    for (const p of shelf.projects) await openProject(studio, this.board, await p.open());
    const all = [...shelf.models, ...shelf.motions];
    if (!all.length) {
      if (shelf.projects.length) { studio.say(`Opened ${baseOf(shelf.projects[0]!.path)}. What was already in this browser is still here too.`); return; }
      const [first] = shelf.left;
      throw new Error(first ? `"${baseOf(first.path)}" cannot be opened here. ${first.why}` : "There is no character and no animation in this. Bring in GLB, FBX, OBJ, DAE, VRM, USDZ or BVH files, or a ZIP or folder that holds them.");
    }
    const chosen = all.length > 1 ? await choose(all, shelf) : all;
    if (!chosen?.length) return;

    const batch: Batch = { alone: chosen.length === 1, refused: new Set(), seen: new Map(), order: 0 };
    const rows: Row[] = [];
    let stop = false;
    const text = h("p", { role: "status" });
    const bar = h("progress", { max: chosen.length, value: 0 });
    const box = showBox({ class: "box", "aria-label": "Bringing in files", oncancel: (e: Event) => { e.preventDefault(); stop = true; } }, h("h2", {}, batch.alone ? "Reading the file" : "Reading the files"), text, bar,
      batch.alone ? null : h("div", { class: "buttons end" }, h("button", { onclick: () => { stop = true; text.textContent = "Stopping after this file…"; } }, "Stop here")));
    try {
      for (const [n, piece] of chosen.entries()) {
        if (stop) break;
        text.textContent = batch.alone ? baseOf(piece.path) : `${n + 1} of ${chosen.length}: ${baseOf(piece.path)}`;
        bar.value = n;
        await breathe();
        try {
          const row = await this.take(piece, shelf.beside, door, batch);
          if (row) rows.push(row);
        } catch (error) {
          if (batch.alone) throw error;
          console.warn(error);
          rows.push({ name: baseOf(piece.path), kind: "failed", notes: [{ kind: "missing", text: error instanceof Error ? error.message : String(error) }], added: [], more: 0 });
        }
      }
    } finally {
      box.close();
      studio.emit("cast");
      await studio.loadSaved();
    }
    if (rows.length === 1 && rows[0]!.character?.rigged && !shelf.left.length) studio.say(`${rows[0]!.name} has a skeleton now. Play an animation to see how it moves, or use Move its joints to change it.`);
    else if (rows.length) await this.finished(rows, shelf);
  }

  /** Reads a file, and asks which bone is which when nobody has said so yet. */
  private async read(piece: Piece, beside: readonly Piece[], refused: Set<string>, pair = true): Promise<ReadModel | { needs: NeedsSkeleton; make: boolean }> {
    const { store } = this.studio;
    const options = { remembered: async (key: string) => (await store.one("skeletons", key))?.parts };
    try {
      return await readModel(piece, beside, options);
    } catch (needs) {
      if (!(needs instanceof NeedsSkeleton)) throw needs;
      const { source, matched, model } = needs;
      // A door or a chest has a few bones too, but no body can be found in them.
      const id = source && source.rig.size >= NEEDED.length ? skeletonKey(source.rig) : null;
      if (!id || !pair || refused.has(id)) return { needs, make: false };
      const answer = await pairBones({ name: baseOf(piece.path), model, source: source!, parts: matched?.parts ?? {}, why: "Limber could not find every part of a body in this skeleton.", canMake: has(model, "isMesh") });
      if (!answer || answer === "make") { refused.add(id); return { needs, make: answer === "make" }; }
      await store.put("skeletons", { id, savedAt: Date.now(), parts: answer });
      return readModel(piece, beside, options);
    }
  }

  private async take(piece: Piece, beside: readonly Piece[], door: Door, batch: Batch): Promise<Row | null> {
    const file = `"${baseOf(piece.path)}"`;
    const got = await this.read(piece, beside, batch.refused, door !== "unrigged");
    if ("needs" in got) {
      const { needs, make } = got;
      const { opened } = needs;
      const body = has(needs.model, "isMesh");
      if (!body && !needs.source) throw new Error(`${file} is empty. It has no body, no skeleton and no animation.`);
      if (!body || door === "motions") {
        if (batch.alone && needs.source && batch.refused.size) return null;
        throw new Error(needs.source ? `The bones in ${file} were not understood, so its animations could not be taken.` : `${file} has no skeleton, so there is no animation in it. If it is a character, bring it in under Characters.`);
      }
      const why = needs.source ? "Its own skeleton could not be used, so it gets a new one." : "It has no skeleton yet, so it gets one here.";
      if (!batch.alone) return { ...(await this.keepWaiting(piece, needs)), notes: opened.notes };
      if (door !== "unrigged" && !make) {
        if (batch.refused.size) return null;
        const answer = await ask(`${opened.name} has no skeleton`, "Limber can find where its joints are and give it one, so that it can move. If it is a sword or another thing to hold, bring it in under Weapons instead.", [["make", "Give it a skeleton"], ["keep", "Keep it for later"]]);
        if (!answer) return null;
        if (answer === "keep") return { ...(await this.keepWaiting(piece, needs)), notes: opened.notes };
      }
      return this.rig({ name: opened.name, piece, beside: opened.used, model: needs.model, why }, opened.notes);
    }

    const { rig } = got.source;
    const notes: Note[] = [{ kind: "found", text: got.how === "file" ? `${count(rig.size, "bone")}. ${HOW.file}` : `${count(rig.size, "bone")}, ${HOW[got.how]}` }];
    const motions = got.motions().filter((m) => !got.hasMesh || m.frames > 2);
    const key = `${skeletonKey(rig)}|${pointsOf(got.model)}`;
    const again = batch.seen.get(key);
    if (!got.hasMesh || door === "motions" || (again && motions.length)) {
      if (!motions.length) throw new Error(got.hasMesh ? `${file} has no animation in it.` : `${file} has a skeleton, but no body to show and no animation.`);
      await this.keepMotions(got, motions, batch);
      if (again) notes.push({ kind: "found", text: `It holds the same character as ${again}, so only its animations were taken.` });
      else if (!got.hasMesh && door === "rigged") notes.push({ kind: "found", text: "It has no body to show, so only its animations were taken." });
      return { name: got.name, kind: "motions", notes: [...notes, ...got.notes], added: motions, more: 0 };
    }
    if (door === "unrigged" && batch.alone) {
      const answer = await ask(`${got.name} already has a skeleton`, "It fits, so the character can move as it is. A new skeleton would replace the work its maker put into it.", [["keep", "Keep its skeleton"], ["make", "Make a new one"]]);
      if (!answer) return null;
      if (answer === "make") {
        const opened = await openModel(piece, beside);
        return this.rig({ name: opened.name, piece, beside: opened.used, model: opened.model, why: "Its own skeleton is left out, and it gets a new one." }, opened.notes);
      }
    }
    batch.seen.set(key, got.name);
    const few = motions.length <= FEW ? motions : [];
    if (few.length) await this.keepMotions(got, few, batch);
    const picture = await portraitOf(got.model);
    const character: SavedCharacter = {
      id: crypto.randomUUID(), savedAt: Date.now() - batch.order++, name: got.name, path: piece.path, file: await piece.open(), beside: await Promise.all(got.used.map(fileOf)),
      ...(got.how === "given" && rig.parts && { parts: rig.parts }), ...(picture && { picture }),
    };
    await this.studio.store.put("characters", character);
    if (batch.seen.size === 1) this.studio.wear(dressed(character, got), few[0]);
    return { name: got.name, kind: "character", notes: [...notes, ...got.notes], added: few, more: motions.length - few.length, character };
  }

  private async keepWaiting(piece: Piece, { opened, source }: NeedsSkeleton): Promise<Row> {
    const waiting = source ? "Its bones are not understood yet" : "Needs a skeleton";
    const picture = await portraitOf(opened.model);
    const character: SavedCharacter = { id: crypto.randomUUID(), savedAt: Date.now(), name: opened.name, path: piece.path, file: await piece.open(), beside: await Promise.all(opened.used.map(fileOf)), waiting, ...(picture && { picture }) };
    await this.studio.store.put("characters", character);
    return { name: opened.name, kind: "waiting", notes: [], added: [], more: 0, character };
  }
  private async keepMotions({ source: { rig } }: ReadModel, motions: readonly Motion[], batch: { order: number }): Promise<void> {
    for (const motion of motions) await this.studio.store.put("motions", { id: crypto.randomUUID(), savedAt: Date.now() - batch.order++, motion, bones: rig.bones, ...(rig.parts && { parts: rig.parts }) });
  }

  /** Has a model given a skeleton, keeps it and puts it on the stage. */
  private async rig(what: Parameters<typeof rigCharacter>[1], notes: readonly Note[], before?: SavedCharacter): Promise<Row | null> {
    const character = await rigCharacter(this.studio, what, before);
    if (!character) return null;
    await this.studio.store.put("characters", character);
    await this.wear(character);
    return { name: character.name, kind: "character", notes, added: [], more: 0, character };
  }
  private async wear(c: SavedCharacter): Promise<void> {
    const read = await readModel(pieceOf(c.path ?? c.name, c.file), piecesOf(c.beside), { parts: c.parts });
    this.studio.wear(dressed(c, read));
    this.studio.emit("cast");
  }

  /** Gives a character that was kept for later its skeleton. */
  finish(c: SavedCharacter): Promise<void> {
    return this.alone(async () => {
      const piece = pieceOf(c.path ?? c.name, c.file);
      const beside = piecesOf(c.beside);
      const got = await this.read(piece, beside, new Set());
      if ("needs" in got) {
        const { needs, make } = got;
        if (needs.source && needs.source.rig.size >= NEEDED.length && !make) return;
        await this.rig({ name: c.name, piece, beside, model: needs.model, why: needs.source ? "Its own skeleton could not be used, so it gets a new one." : "It has no skeleton yet, so it gets one here." }, [], c);
      } else {
        const { waiting: _, ...rest } = c;
        const ready: SavedCharacter = { ...rest, ...(got.source.rig.parts && { parts: got.source.rig.parts }) };
        await this.studio.store.put("characters", ready);
        await this.wear(ready);
      }
      this.studio.say(`${c.name} can move now.`);
    });
  }
  /** Opens the joints of a character whose skeleton was made here, where they were put last. */
  moveJoints(c: SavedCharacter): Promise<void> {
    return this.alone(async () => {
      const { name, file, beside } = c.rigged!;
      const piece = pieceOf(name, file);
      const opened = await openModel(piece, piecesOf(beside));
      const row = await this.rig({ name: shownName(c), piece, beside: piecesOf(beside), model: opened.model, why: "The dots are where you put them last." }, [], c);
      if (row) this.studio.say("The new skeleton is on.");
    });
  }
  /** Lets someone say again which bone is which. */
  pairAgain(c: SavedCharacter): Promise<void> {
    return this.alone(async () => {
      const piece = pieceOf(c.path ?? c.name, c.file);
      const read = await readModel(piece, piecesOf(c.beside), { parts: c.parts });
      const { source, model } = read;
      const answer = await pairBones({ name: shownName(c), model, source, parts: source.rig.parts ?? {}, why: "This is how its bones are paired now.", canMake: true });
      if (!answer) return;
      if (answer === "make") {
        const opened = await openModel(piece, piecesOf(c.beside));
        await this.rig({ name: shownName(c), piece, beside: piecesOf(c.beside), model: opened.model, why: "Its own skeleton is left out, and it gets a new one." }, [], c);
        return;
      }
      await this.studio.store.put("skeletons", { id: skeletonKey(source.rig), savedAt: Date.now(), parts: answer });
      const changed = { ...c, parts: answer };
      await this.studio.store.put("characters", changed);
      await this.wear(changed);
      this.studio.say("Its bones are paired the new way.");
    });
  }
  /** Copies every animation in a character's own file to My animations. */
  takeMotions(c: SavedCharacter): Promise<void> {
    return this.alone(async () => {
      this.studio.say("Reading its animations…");
      await breathe();
      const read = await readModel(pieceOf(c.path ?? c.name, c.file), piecesOf(c.beside), { parts: c.parts });
      const motions = read.motions().filter((m) => m.frames > 2);
      if (!motions.length) throw new Error(`The file of ${shownName(c)} has no animation in it.`);
      await this.keepMotions(read, motions, { order: 0 });
      await this.studio.loadSaved();
      this.studio.say(`Added ${count(motions.length, "animation")} to My animations.`);
    });
  }

  private async finished(rows: readonly Row[], shelf: Shelf): Promise<void> {
    const { studio } = this;
    const added = rows.flatMap((r) => r.added);
    const of = (kind: Row["kind"]) => rows.filter((r) => r.kind === kind).length;
    // An animation on its own goes on the stage, so there is something to see.
    if (!of("character") && added.length) await studio.attempt(() => { const first = studio.saved.find((s) => s.motion === added[0] || s.motion.name === added[0]!.name); if (first) { studio.openSaved(first); studio.setPlaying(true); } });
    const sum = [of("character") && count(of("character"), "character"), added.length && count(added.length, "animation"), of("waiting") && `${count(of("waiting"), "model")} without a skeleton`].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1");
    const told = rows.filter((r) => r.kind === "waiting" || r.kind === "failed" || r.more || r.notes.some((n) => n.kind === "missing" || (n.kind === "fixed" && r.kind === "character")) || (rows.length === 1 && /^\d+ bones?, with/.test(r.notes[0]?.text ?? "")));
    if (!told.length && !shelf.left.length) { studio.say(`Brought in ${sum}${added.length ? ". Find them under My animations" : ""}.`.replace("Find them", added.length === 1 ? "Find it" : "Find them")); return; }

    const words = { found: "Found", fixed: "Put right", missing: "Missing" };
    const then = (label: string, job: () => void) => h("button", { onclick: () => { box.close(); job(); } }, label);
    const box: HTMLDialogElement = showBox({ class: "box report", "aria-label": "What was brought in" }, h("h2", {}, sum ? `Brought in ${sum}` : "Nothing could be brought in"),
      h("ul", { class: "report-rows" }, ...told.map((r) => h("li", {},
        h("strong", {}, r.name),
        ...(r.kind === "waiting" ? [h("p", { class: "missing" }, h("span", {}, "Waiting"), r.character!.waiting === "Needs a skeleton" ? "It has no skeleton yet. You find it under Characters." : "Its bones are not paired yet. You find it under Characters.")] : []),
        ...r.notes.map((n) => h("p", { class: n.kind }, h("span", {}, r.kind === "failed" ? "Left out" : words[n.kind]), n.text)),
        r.kind === "waiting" ? h("div", { class: "buttons" }, then(r.character!.waiting === "Needs a skeleton" ? "Give it a skeleton" : "Pair its bones", () => void this.finish(r.character!))) : null,
        r.more ? h("div", { class: "buttons" }, h("button", { onclick: (e: Event) => { (e.target as HTMLButtonElement).disabled = true; void this.takeMotions(r.character!); } }, `Add its ${r.more} animations`)) : null))),
      told.length < rows.length ? h("p", { class: "hint" }, `The other ${count(rows.length - told.length, "file")} needed nothing put right.`) : null,
      shelf.left.length ? h("details", {}, h("summary", {}, `${count(shelf.left.length, "file")} could not be used`), h("ul", { class: "report-rows" }, ...shelf.left.slice(0, 100).map((l) => h("li", {}, h("strong", {}, baseOf(l.path)), h("p", {}, l.why))))) : null,
      h("div", { class: "buttons end" }, h("button", { class: "primary", autofocus: true, onclick: () => box.close() }, "Done")));
  }
}

/** Shows what a ZIP, a folder or a handful of files holds, to choose from. */
function choose(all: readonly Piece[], shelf: Shelf): Promise<Piece[] | null> {
  const stem = (p: Piece) => baseOf(p.path).replace(/\.[^.]+$/, "").toLowerCase();
  const rank = (p: Piece) => { const n = BEST.indexOf(endingOf(p.path)); return n < 0 ? -1 : n; };
  const best = new Map<string, Piece>();
  for (const p of all) { const was = best.get(stem(p)); if (!was || rank(p) < rank(was)) best.set(stem(p), p); }
  const same = (p: Piece) => { const b = best.get(stem(p))!; return endingOf(b.path) === endingOf(p.path) ? null : b; };
  const chosen = new Set(all.filter((p) => !same(p)));
  return new Promise((ok) => {
    let answer: Piece[] | null = null;
    const go = h("button", { class: "primary", onclick: () => { answer = all.filter((p) => chosen.has(p)); box.close(); } });
    const show = () => { go.textContent = `Bring in ${count(chosen.size, "file")}`; go.disabled = !chosen.size; };
    const boxes = all.map((p) => {
      const folder = p.path.slice(0, -baseOf(p.path).length - 1);
      const twin = same(p);
      const row = check(baseOf(p.path), chosen.has(p), (on) => { if (on) chosen.add(p); else chosen.delete(p); show(); });
      row.append(h("small", {}, [twin ? `the same as ${baseOf(twin.path)}` : folder, sizeOf(p.size)].filter(Boolean).join(", ")));
      return { p, row, input: row.querySelector("input")! };
    });
    const all_ = (on: boolean) => { for (const { p, input } of boxes) { input.checked = on; if (on) chosen.add(p); else chosen.delete(p); } show(); };
    const box = showBox({ class: "box report", "aria-label": "What to bring in", onclose: () => ok(answer) }, h("h2", {}, `There are ${all.length} characters and animations in this`),
      h("p", { class: "hint" }, `Choose what to bring in.${shelf.beside.length ? ` ${count(shelf.beside.length, "picture or data file", "pictures and data files")} beside them will be used where they belong.` : ""}`),
      h("div", { class: "buttons" }, h("button", { onclick: () => all_(true) }, "Choose all"), h("button", { onclick: () => all_(false) }, "Choose none")),
      h("ul", { class: "choices" }, ...boxes.map(({ row }) => h("li", {}, row))),
      h("div", { class: "buttons end" }, go, h("button", { class: "quiet-button", onclick: () => box.close() }, "Cancel")));
    show();
  });
}

/** Reads everything in a drop, with whole folders. It must be called while the drop is still happening. */
async function dropped(data: DataTransfer): Promise<Piece[]> {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.() ?? null);
  const loose = [...data.files];
  if (!entries.some((e) => e?.isDirectory)) return loose.map((f) => pieceOf(f.name, f));
  const out: Piece[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (out.length > 20_000) throw new Error("This folder holds more than 20,000 files. Bring in the folder of one character or pack.");
    if (entry.isFile) { const file = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail)); out.push(pieceOf(entry.fullPath, file)); return; }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // A folder is given in portions, and an empty one ends it.
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!part.length) return;
      for (const e of part) await walk(e);
    }
  };
  for (const e of entries) if (e) await walk(e);
  return out;
}

/** Lets files be dropped or pasted anywhere on the page. */
export function acceptDrops(importer: Importer, studio: Studio): void {
  const sign = h("div", { class: "drop-sign", hidden: true }, h("p", {}, h("strong", {}, "Drop it here"), "Characters, animations, whole folders and ZIP files"));
  document.body.append(sign);
  const holds = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
  const covered = () => Boolean(document.querySelector("dialog[open]"));
  addEventListener("dragover", (e) => {
    if (!holds(e)) return;
    // Without this, letting go of a file would leave the app and open the file instead.
    e.preventDefault();
    e.dataTransfer!.dropEffect = covered() ? "none" : "copy";
    sign.hidden = covered();
  });
  addEventListener("dragleave", (e) => { if (!e.relatedTarget) sign.hidden = true; });
  addEventListener("drop", (e) => {
    if (!holds(e)) return;
    e.preventDefault();
    sign.hidden = true;
    if (covered()) return;
    const files = dropped(e.dataTransfer!);
    void studio.attempt(async () => importer.bring(await files, null));
  });
  addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    if (!files.length || covered()) return;
    e.preventDefault();
    void importer.bringFiles(files, null);
  });
}
