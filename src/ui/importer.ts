import type { Mesh, Object3D } from "three";
import { baseOf, endingOf, type Piece, pieceOf, type Shelf, sortFiles } from "../core/bundle";
import { Humanoid } from "../core/humanoid";
import { has, NeedsSkeleton, type Note, openModel, type ReadModel, readModel } from "../core/import";
import { NEEDED, type Parts, skeletonKey } from "../core/match";
import type { Motion } from "../core/motion";
import type { Rig } from "../core/rig";
import type { SavedCharacter } from "../core/store";
import { desktop, placeOf } from "./computer";
import { dressed, fileOf, piecesOf, shownName } from "./characters";
import { ask, breathe, check, h, showBox } from "./dom";
import { pairBones } from "./matcher";
import { portraitOf } from "./portrait";
import { rigCharacter } from "./rigger";
import { gaitsFor } from "./beast";
import type { Unrigged } from "./skeleton";
import type { Studio } from "./studio";

/** What someone said they were bringing. Null when files were dropped, so the files themselves decide. */
export type Door = "rigged" | "unrigged" | "motions" | null;

export interface Row {
  readonly name: string;
  readonly kind: "character" | "motions" | "waiting" | "failed";
  readonly notes: readonly Note[];
  /** Animations that went to My animations. */
  readonly added: readonly Motion[];
  /** Animations it still holds. */
  readonly more: number;
  readonly character?: SavedCharacter;
}
export interface Brought { readonly rows: readonly Row[]; readonly left: Shelf["left"]; readonly project: string | null }

/** Who answers when the files do not say enough. For a person these are boxes to click in. */
export interface Ways {
  /** Which of many files to bring in. Null when they change their mind. */
  choose(all: readonly Piece[], shelf: Shelf): Promise<readonly Piece[] | null>;
  /** Which bone is which. "make" gives it a new skeleton, "keep" keeps it for later, null leaves it. */
  pair(what: Parameters<typeof pairBones>[0]): Promise<Parts | "make" | "keep" | null>;
  /** For a model without a skeleton. */
  bare(name: string): Promise<"make" | "keep" | null>;
  /** For a model that was called unrigged and has a skeleton that fits. */
  clothed(name: string): Promise<"make" | "keep" | null>;
  rig(what: Unrigged, before?: SavedCharacter): Promise<SavedCharacter | null>;
  /** Changes the stage, as whoever asked for it. */
  change(label: string, job: () => void): void;
  /** Shows how far it is. */
  working(total: number): { on(n: number, name: string): void; stopped(): boolean; close(): void };
}

/** What one round of bringing in files knows so far. */
interface Batch { readonly ways: Ways; readonly alone: boolean; readonly refused: Set<string>; readonly seen: Map<string, string>; order: number }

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
const FOUR = "It is an animal on four legs. The legs were told apart by where they stand, so look at it in an animation.";
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sizeOf = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

function pointsOf(model: Object3D): string {
  let [meshes, points] = [0, 0];
  model.traverse((o) => { const m = o as Mesh; if (m.isMesh) { meshes++; points += m.geometry.getAttribute("position")?.count ?? 0; } });
  return `${meshes} ${points}`;
}

/** Has the desktop app open a Blender file with the Blender on this computer. */
const blended = (studio: Studio) => async (piece: Piece): Promise<Piece> => {
  studio.say(`Blender opens ${baseOf(piece.path)}. This takes a moment.`);
  const file = await piece.open();
  // From where it lies, Blender also finds the pictures beside it.
  const place = await placeOf(file);
  const glb = await desktop!.ask("blend", place ? { place } : { data: new Uint8Array(await file.arrayBuffer()) });
  return pieceOf(piece.path.replace(/\.blend$/i, ".glb"), new Blob([glb as BlobPart]));
};

/** Brings characters and animations in from files, folders and ZIPs, and asks only what the files do not say. */
export class Importer {
  private last: Promise<unknown> = Promise.resolve();
  readonly person: Ways;
  /** Opens a project, which a person brought or an AI. The app sets it. */
  onproject: (file: Blob, person: boolean) => Promise<void> = async () => {};
  constructor(private readonly studio: Studio) {
    this.person = byHand(studio);
  }

  /** Runs one thing after another, so two boxes never ask at once. */
  private alone(job: () => Promise<void>): Promise<void> {
    return this.next(() => this.studio.attempt(job));
  }
  private next<T>(job: () => Promise<T>): Promise<T> {
    const made = this.last.then(job);
    this.last = made.catch(() => {});
    return made;
  }
  bringFiles(files: readonly File[], door: Door): Promise<void> {
    return this.bring(files.map((f) => pieceOf(f.webkitRelativePath || f.name, f)), door);
  }
  /** Told about a video, which is read by a tool of its own. */
  onvideo: (file: File) => void = () => {};
  bring(files: readonly Piece[], door: Door): Promise<void> {
    const [film] = files;
    if (files.length === 1 && /\.(mp4|m4v|webm|mov|mkv)$/i.test(film!.path)) return this.alone(async () => { const data = await film!.open(); this.onvideo(new File([data], film!.path.split("/").at(-1)!, { type: data.type })); });
    return this.alone(async () => {
      const { studio } = this;
      const got = await this.run(files, door, this.person);
      if (!got) return;
      const { rows, left, project } = got;
      if (rows.length === 1 && rows[0]!.character?.rigged && !left.length) studio.say(`${rows[0]!.name} has a skeleton now. Play an animation to see how it moves, or use Move its joints to change it.`);
      else if (rows.length) this.finished(rows, left);
      else if (project && !studio.message?.text.startsWith("Opened")) studio.say(`Opened ${project}. What was already in Limber is still here too.`);
    });
  }
  /** Brings files in with someone else's answers, and gives back what came of it. */
  bringFor(files: readonly Piece[], door: Door, ways: Ways): Promise<Brought | null> {
    return this.next(() => this.run(files, door, ways));
  }

  private async run(files: readonly Piece[], door: Door, ways: Ways): Promise<Brought | null> {
    const { studio } = this;
    const shelf = await sortFiles(files, desktop ? blended(studio) : undefined);
    for (const p of shelf.projects) await this.onproject(await p.open(), ways === this.person);
    const all = [...shelf.models, ...shelf.motions];
    if (!all.length) {
      if (shelf.projects.length) return { rows: [], left: shelf.left, project: baseOf(shelf.projects[0]!.path) };
      const [first] = shelf.left;
      throw new Error(first ? `"${baseOf(first.path)}" cannot be opened here. ${first.why}` : "There is no character and no animation in this. Bring in GLB, FBX, OBJ, DAE, VRM, USDZ or BVH files, or a ZIP or folder that holds them.");
    }
    const chosen = all.length > 1 ? await ways.choose(all, shelf) : all;
    if (!chosen?.length) return null;

    const batch: Batch = { ways, alone: chosen.length === 1, refused: new Set(), seen: new Map(), order: 0 };
    const rows: Row[] = [];
    const box = ways.working(chosen.length);
    try {
      for (const [n, piece] of chosen.entries()) {
        if (box.stopped()) break;
        box.on(n, baseOf(piece.path));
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
    // An animation on its own goes on the stage, so there is something to see.
    const added = rows.flatMap((r) => r.added);
    if (added.length && !rows.some((r) => r.kind === "character")) {
      const first = studio.saved.find((s) => s.motion === added[0] || s.motion.name === added[0]!.name);
      if (first) await studio.attempt(() => { ways.change(`Open ${first.motion.name}`, () => studio.openSaved(first)); studio.setPlaying(true); });
    }
    return { rows, left: shelf.left, project: null };
  }

  /** Reads a file, and asks which bone is which when nobody has said so yet. */
  private async read(piece: Piece, beside: readonly Piece[], refused: Set<string>, ways: Ways, pair = true): Promise<ReadModel | { needs: NeedsSkeleton; answer: "make" | "keep" | null }> {
    const { store } = this.studio;
    const options = { remembered: async (key: string) => (await store.one("skeletons", key))?.parts };
    try {
      return await readModel(piece, beside, options);
    } catch (needs) {
      if (!(needs instanceof NeedsSkeleton)) throw needs;
      const { source, matched, model } = needs;
      // A door or a chest has a few bones too, but no body can be found in them.
      const id = source && source.rig.size >= NEEDED.length ? skeletonKey(source.rig) : null;
      if (!id || !pair || refused.has(id)) return { needs, answer: null };
      const answer = await ways.pair({ name: baseOf(piece.path), model, source: source!, parts: matched?.parts ?? {}, why: "Limber could not find every part of a body in this skeleton.", canMake: has(model, "isMesh") });
      if (!answer || typeof answer === "string") { refused.add(id); return { needs, answer }; }
      await store.put("skeletons", { id, savedAt: Date.now(), parts: answer });
      return readModel(piece, beside, options);
    }
  }

  private async take(piece: Piece, beside: readonly Piece[], door: Door, batch: Batch): Promise<Row | null> {
    const file = `"${baseOf(piece.path)}"`;
    const { ways } = batch;
    const got = await this.read(piece, beside, batch.refused, ways, door !== "unrigged");
    if ("needs" in got) {
      const { needs } = got;
      const { opened } = needs;
      const body = has(needs.model, "isMesh");
      if (!body && !needs.source) throw new Error(`${file} is empty. It has no body, no skeleton and no animation.`);
      if (!body || door === "motions") {
        if (batch.alone && needs.source && batch.refused.size) return null;
        throw new Error(needs.source ? `The bones in ${file} were not understood, so its animations could not be taken.` : `${file} has no skeleton, so there is no animation in it. If it is a character, bring it in under Characters.`);
      }
      const why = needs.source ? "Its own skeleton could not be used, so it gets a new one." : "It has no skeleton yet, so it gets one here.";
      if (!batch.alone || got.answer === "keep") return { ...(await this.keepWaiting(piece, needs)), notes: opened.notes };
      if (door !== "unrigged" && got.answer !== "make") {
        if (batch.refused.size) return null;
        const answer = await ways.bare(opened.name);
        if (!answer) return null;
        if (answer === "keep") return { ...(await this.keepWaiting(piece, needs)), notes: opened.notes };
      }
      return this.rigNew(ways, { name: opened.name, piece, beside: opened.used, model: needs.model, why }, opened.notes);
    }

    const { rig } = got.source;
    const notes: Note[] = [{ kind: "found", text: got.how === "file" ? `${count(rig.size, "bone")}. ${HOW.file}` : got.how === "shape" && new Humanoid(rig).fourLegged ? `${count(rig.size, "bone")}. ${FOUR}` : `${count(rig.size, "bone")}, ${HOW[got.how]}` }];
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
      const answer = await ways.clothed(got.name);
      if (!answer) return null;
      if (answer === "make") {
        const opened = await openModel(piece, beside);
        return this.rigNew(ways, { name: opened.name, piece, beside: opened.used, model: opened.model, why: "Its own skeleton is left out, and it gets a new one." }, opened.notes);
      }
    }
    const { name, told } = await this.freeName(got.name);
    batch.seen.set(key, name);
    const few = motions.length <= FEW ? motions : [];
    if (few.length) await this.keepMotions(got, few, batch);
    const picture = await portraitOf(got.model);
    const character: SavedCharacter = {
      id: crypto.randomUUID(), savedAt: Date.now() - batch.order++, name, path: piece.path, file: await piece.open(), beside: await Promise.all(got.used.map(fileOf)),
      ...(got.how === "given" && rig.parts && { parts: rig.parts }), ...(picture && { picture }),
    };
    await this.studio.store.put("characters", character);
    if (batch.seen.size === 1) ways.change(`Bring in ${name}`, () => this.studio.wear(dressed(character, got), few[0], `Bring in ${name}`));
    return { name, kind: "character", notes: [...notes, ...got.notes, ...told], added: few, more: motions.length - few.length, character };
  }

  private async keepWaiting(piece: Piece, { opened, source }: NeedsSkeleton): Promise<Row> {
    const waiting = source ? "Its bones are not understood yet" : "Needs a skeleton";
    const picture = await portraitOf(opened.model);
    const { name } = await this.freeName(opened.name);
    const character: SavedCharacter = { id: crypto.randomUUID(), savedAt: Date.now(), name, path: piece.path, file: await piece.open(), beside: await Promise.all(opened.used.map(fileOf)), waiting, ...(picture && { picture }) };
    await this.studio.store.put("characters", character);
    return { name, kind: "waiting", notes: [], added: [], more: 0, character };
  }
  private async keepMotions({ source: { rig } }: ReadModel, motions: readonly Motion[], batch: { order: number }): Promise<void> {
    for (const motion of motions) await this.studio.store.put("motions", { id: crypto.randomUUID(), savedAt: Date.now() - batch.order++, motion, bones: rig.bones, ...(rig.parts && { parts: rig.parts }) });
  }

  /** Two characters with one name could not be told apart, so the second gets a number. */
  private async freeName(name: string): Promise<{ name: string; told: Note[] }> {
    const taken = new Set((await this.studio.store.all("characters")).map(shownName));
    let free = name;
    for (let n = 2; taken.has(free); n++) free = `${name} ${n}`;
    return { name: free, told: free === name ? [] : [{ kind: "found", text: `There is a "${name}" already, so this one is called "${free}".` }] };
  }
  private async rigNew(ways: Ways, what: Unrigged, notes: readonly Note[]): Promise<Row | null> {
    const { name, told } = await this.freeName(what.name);
    return this.rig(ways, { ...what, name }, [...notes, ...told]);
  }
  /** Has a model given a skeleton, keeps it and puts it on the stage. */
  private async rig(ways: Ways, what: Unrigged, notes: readonly Note[], before?: SavedCharacter): Promise<Row | null> {
    const character = await ways.rig(what, before);
    if (!character) return null;
    await this.studio.store.put("characters", character);
    await this.wear(character, ways);
    const beast = character.rigged?.beast;
    if (beast) {
      // Its gaits are made for its own build, so they are there from the start.
      const gaits = gaitsFor(this.studio.rig, beast.shape, character.name);
      if (!before?.rigged?.beast) await this.studio.keep(gaits);
      ways.change(`${character.name} walks`, () => this.studio.open(gaits[0]!));
    }
    return { name: character.name, kind: "character", notes, added: [], more: 0, character };
  }
  private async wear(c: SavedCharacter, ways: Ways): Promise<readonly Note[]> {
    const read = await readModel(pieceOf(c.path ?? c.name, c.file), piecesOf(c.beside), { parts: c.parts });
    ways.change(`Use ${shownName(c)}`, () => this.studio.wear(dressed(c, read)));
    this.studio.emit("cast");
    return read.notes;
  }

  /** Gives a character that was kept for later its skeleton. */
  finish(c: SavedCharacter): Promise<void> {
    return this.alone(async () => { if (await this.finishWith(c, this.person)) this.studio.say(`${c.name} can move now.`); });
  }
  /** Opens the joints of a character whose skeleton was made here, where they were put last. */
  moveJoints(c: SavedCharacter): Promise<void> {
    return this.alone(async () => { if (await this.rigAgain(c, this.person)) this.studio.say("The new skeleton is on."); });
  }
  finishFor(c: SavedCharacter, ways: Ways): Promise<boolean> { return this.next(() => this.finishWith(c, ways)); }
  rigAgainFor(c: SavedCharacter, ways: Ways): Promise<boolean> { return this.next(() => this.rigAgain(c, ways)); }

  private async finishWith(c: SavedCharacter, ways: Ways): Promise<boolean> {
    const piece = pieceOf(c.path ?? c.name, c.file);
    const beside = piecesOf(c.beside);
    const got = await this.read(piece, beside, new Set(), ways);
    if ("needs" in got) {
      const { needs, answer } = got;
      if (needs.source && needs.source.rig.size >= NEEDED.length && answer !== "make") return false;
      return Boolean(await this.rig(ways, { name: c.name, piece, beside, model: needs.model, why: needs.source ? "Its own skeleton could not be used, so it gets a new one." : "It has no skeleton yet, so it gets one here." }, [], c));
    }
    const { waiting: _, ...rest } = c;
    const ready: SavedCharacter = { ...rest, ...(got.source.rig.parts && { parts: got.source.rig.parts }) };
    await this.studio.store.put("characters", ready);
    await this.wear(ready, ways);
    return true;
  }
  private async rigAgain(c: SavedCharacter, ways: Ways): Promise<boolean> {
    const { name, file, beside } = c.rigged!;
    const piece = pieceOf(name, file);
    const opened = await openModel(piece, piecesOf(beside));
    return Boolean(await this.rig(ways, { name: shownName(c), piece, beside: piecesOf(beside), model: opened.model, why: "The dots are where you put them last." }, [], c));
  }
  /** Lets someone say again which bone is which. */
  pairAgain(c: SavedCharacter): Promise<void> {
    return this.alone(async () => {
      const piece = pieceOf(c.path ?? c.name, c.file);
      const { source, model } = await readModel(piece, piecesOf(c.beside), { parts: c.parts });
      const answer = await pairBones({ name: shownName(c), model, source, parts: source.rig.parts ?? {}, why: "This is how its bones are paired now.", canMake: true });
      if (!answer) return;
      if (answer === "make") {
        const opened = await openModel(piece, piecesOf(c.beside));
        await this.rig(this.person, { name: shownName(c), piece, beside: piecesOf(c.beside), model: opened.model, why: "Its own skeleton is left out, and it gets a new one." }, [], c);
        return;
      }
      await this.pairAs(c, source.rig, answer, this.person);
      this.studio.say("Its bones are paired the new way.");
    });
  }
  /** Keeps which bone is which, for this character and for others with the same skeleton. */
  async pairAs(c: SavedCharacter, rig: Rig, parts: Parts, ways: Ways): Promise<readonly Note[]> {
    await this.studio.store.put("skeletons", { id: skeletonKey(rig), savedAt: Date.now(), parts });
    const { waiting: _, ...rest } = c;
    const changed: SavedCharacter = { ...rest, parts };
    await this.studio.store.put("characters", changed);
    return this.wear(changed, ways);
  }
  /** Copies every animation in a character's own file to My animations. */
  takeMotions(c: SavedCharacter): Promise<void> {
    return this.alone(async () => {
      this.studio.say("Reading its animations…");
      await breathe();
      this.studio.say(`Added ${count((await this.motionsOf(c)).length, "animation")} to My animations.`);
    });
  }
  async motionsOf(c: SavedCharacter): Promise<Motion[]> {
    const read = await readModel(pieceOf(c.path ?? c.name, c.file), piecesOf(c.beside), { parts: c.parts });
    const motions = read.motions().filter((m) => m.frames > 2);
    if (!motions.length) throw new Error(`The file of ${shownName(c)} has no animation in it.`);
    await this.keepMotions(read, motions, { order: 0 });
    await this.studio.loadSaved();
    return motions;
  }

  private finished(rows: readonly Row[], left: Shelf["left"]): void {
    const { studio } = this;
    const added = rows.flatMap((r) => r.added);
    const of = (kind: Row["kind"]) => rows.filter((r) => r.kind === kind).length;
    const sum = [of("character") && count(of("character"), "character"), added.length && count(added.length, "animation"), of("waiting") && `${count(of("waiting"), "model")} without a skeleton`].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1");
    const told = rows.filter((r) => r.kind === "waiting" || r.kind === "failed" || r.more || r.notes.some((n) => n.kind === "missing" || (n.kind === "fixed" && r.kind === "character")) || (rows.length === 1 && /^\d+ bones?, with/.test(r.notes[0]?.text ?? "")));
    if (!told.length && !left.length) { studio.say(`Brought in ${sum}${added.length ? ". Find them under My animations" : ""}.`.replace("Find them", added.length === 1 ? "Find it" : "Find them")); return; }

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
      left.length ? h("details", {}, h("summary", {}, `${count(left.length, "file")} could not be used`), h("ul", { class: "report-rows" }, ...left.slice(0, 100).map((l) => h("li", {}, h("strong", {}, baseOf(l.path)), h("p", {}, l.why))))) : null,
      h("div", { class: "buttons end" }, h("button", { class: "primary", autofocus: true, onclick: () => box.close() }, "Done")));
  }
}

/** For each file, the better one that holds the same thing, or null when it is the best itself. */
export function twinsIn(all: readonly Piece[]): (p: Piece) => Piece | null {
  const stem = (p: Piece) => baseOf(p.path).replace(/\.[^.]+$/, "").toLowerCase();
  const rank = (p: Piece) => { const n = BEST.indexOf(endingOf(p.path)); return n < 0 ? -1 : n; };
  const best = new Map<string, Piece>();
  for (const p of all) { const was = best.get(stem(p)); if (!was || rank(p) < rank(was)) best.set(stem(p), p); }
  return (p) => { const b = best.get(stem(p))!; return endingOf(b.path) === endingOf(p.path) ? null : b; };
}

/** Asks a person, in boxes over the page. */
function byHand(studio: Studio): Ways {
  return {
    choose, pair: pairBones, rig: (what, before) => rigCharacter(studio, what, before), change: (_, job) => job(),
    bare: (name) => ask(`${name} has no skeleton`, "Limber can find where its joints are and give it one, so that it can move. If it is a sword or another thing to hold, bring it in under Hold instead.", [["make", "Give it a skeleton"], ["keep", "Keep it for later"]]),
    clothed: (name) => ask(`${name} already has a skeleton`, "It fits, so the character can move as it is. A new skeleton would replace the work its maker put into it.", [["keep", "Keep its skeleton"], ["make", "Make a new one"]]),
    working(total) {
      let stop = false;
      const text = h("p", { role: "status" });
      const bar = h("progress", { max: total, value: 0 });
      const box = showBox({ class: "box", "aria-label": "Bringing in files", oncancel: (e: Event) => { e.preventDefault(); stop = true; } }, h("h2", {}, total === 1 ? "Reading the file" : "Reading the files"), text, bar,
        total === 1 ? null : h("div", { class: "buttons end" }, h("button", { onclick: () => { stop = true; text.textContent = "Stopping after this file…"; } }, "Stop here")));
      return { on(n, name) { text.textContent = total === 1 ? name : `${n + 1} of ${total}: ${name}`; bar.value = n; }, stopped: () => stop, close: () => box.close() };
    },
  };
}

/** Shows what a ZIP, a folder or a handful of files holds, to choose from. */
function choose(all: readonly Piece[], shelf: Shelf): Promise<Piece[] | null> {
  const same = twinsIn(all);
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
