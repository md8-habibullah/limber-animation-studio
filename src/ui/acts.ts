import { Vector3 } from "three";
import { holdFrames, shiftTime, TWEEN_NAMES } from "../core/between";
import { standing } from "../core/blend";
import { pieceOf } from "../core/bundle";
import { NeedsSkeleton, readModel } from "../core/import";
import { matchParts, NEEDED, type Parts, twinOf, withSpineOf, wrongWith } from "../core/match";
import { cut, type Motion, secondsOf } from "../core/motion";
import { everyJoint, type Group, GROUP_NAMES, groupsOf, jointsOf, onlyPart } from "../core/part";
import { Pose } from "../core/pose";
import { inPlace } from "../core/retarget";
import { readRig, type Rig } from "../core/rig";
import { rigOf, type SavedCharacter } from "../core/store";
import { type Strip, stripOf } from "../core/strips";
import { alike, hint } from "../commands/fields";
import { finds } from "../commands/words";
import { ANIMALS, buildAnimal, GAITS, gaitMotion, type GaitSettings, NATURAL } from "../labs/animals";
import { type Balloon, EMPTY, newPage, type Page, pageHeight, panelCount, type Picture } from "../labs/comic";
import type { Beast } from "../labs/beast";
import { MARKS, type Marks } from "../labs/joints";
import { type Measured, measure } from "../labs/measure";
import { PIECES } from "../labs/pieces";
import { type Change, type PoseKey, poseLayer } from "../labs/posing";
import { asItIs, giveWeight, joinAll, MOVES, mirrored, NO_WEIGHT, reshape, walkPath } from "../labs/recipes";
import { fallOnto, getUp, lyingOn, simulateFall } from "../labs/ragdoll";
import { DIRECTIONS, LOOKS } from "../labs/shape";
import { frameShot } from "../labs/shots";
import { planSheet } from "../labs/sprites";
import { fileName, type Format, isBare, isPicture, TARGETS } from "../labs/targets";
import { coatOf, surfacesOf } from "../labs/surface";
import { closeHand, NO_OFFSET } from "../labs/weapons";
import { stretches, stretchStops } from "../labs/tryout";
import { characters, piecesOf, shownName } from "./characters";
import { pagesPdf, readPictures, renderPage } from "./comic";
import type { Acts, Answer, Asked, Made, Room } from "./desk";
import { breathe, few, h } from "./dom";
import { saveDirections } from "./edit";
import { filmFile, type Given, modelFiles, openProject, packed, projectFile, setFor } from "./give";
import { type Row, twinsIn, type Ways } from "./importer";
import { type Cell, follow, type From, lookScreen, lookSheet } from "./look";
import { markAnimation } from "./library";
import { drawSheet, sheetFile } from "./photo";
import { firstPose } from "./picking";
import { savePose, usePose } from "./poses";
import { cleanUp, intoKeys, tweened } from "./tweens";
import { blinkBySelf, followWith, keyFace, type LookAt, NO_FACE, speakWith } from "./faces";
import { FACE } from "../core/face";
import { type Expression, expressionOf } from "../labs/faces";
import { boardPdf, bodyAt, degreesOf, dress, figureAt, groupAt, newShot, photograph, RATIOS, recordActor, recordFigure, Scene } from "./scene";
import { beastAlone } from "./beast";
import { type RiggedAlone, rigAlone, type RigPlan } from "./skeleton";
import { type Character, fitMotion, type Studio, type Work } from "./studio";

const RAD = Math.PI / 180;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const said = (n: number, places = 2) => String(Number(n.toFixed(places)));
const jpeg = (canvas: HTMLCanvasElement): Promise<Blob> => new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("The picture could not be made."))), "image/jpeg", 0.88));
/** A picture no larger than an AI can make use of. */
function smaller(canvas: HTMLCanvasElement, most = 1400): HTMLCanvasElement {
  const k = Math.min(1, most / Math.max(canvas.width, canvas.height));
  if (k === 1) return canvas;
  const out = h("canvas", { width: Math.round(canvas.width * k), height: Math.round(canvas.height * k) });
  const ink = out.getContext("2d")!;
  ink.imageSmoothingQuality = "high";
  ink.fillStyle = "#4b5259";
  ink.fillRect(0, 0, out.width, out.height);
  ink.drawImage(canvas, 0, 0, out.width, out.height);
  return out;
}

/** What every command does. The list in `commands/list.ts` describes them. */
export function makeActs(room: Room): Acts {
  const { studio, view, board, hands, importer, media, hidden } = room;
  const { store, library } = studio;

  // What they share -----------------------------------------------------------------------------
  /** Makes one step of undo, and shows the person who did it. */
  const change = (asked: Asked, label: string, job: () => void, was?: Work) => {
    if (was && (was.motion !== studio.motion || was.layers !== studio.layers || was.character !== studio.character))
      throw new Error("The user changed the stage while this was being worked out, so it was left as they have it. Call get_state, and try again.");
    studio.together(label, asked.by, job);
    if (asked.by) studio.say(`${asked.by}: ${label}`);
  };
  const lengthOf = (m: Motion) => `${m.frames} frames (0 to ${m.frames - 1}), ${secondsOf(m).toFixed(1)} s`;
  const onStage = () => `On the stage: ${studio.character.name} with "${studio.motion.name}", ${lengthOf(studio.motion)}.`;
  const frameIn = (frame: number) => { if (frame > studio.motion.frames - 1) throw new Error(`There is no frame ${frame}. The last one is ${studio.motion.frames - 1}.`); return frame; };
  const playNow = () => { if (!hidden) studio.setPlaying(true); };
  const people = (what: string) => { if (studio.body.fourLegged) throw new Error(`${what} works with a person, and an animal is on the stage. Use use_character first.`); };

  /** An animation by its id or name, as it was made and on the skeleton it was made on. */
  const findMotion = (word: string): { name: string; motion: () => Motion; rig: () => Rig } => {
    const { clips } = library.index;
    // One written exactly like it comes before one that is only like it.
    const mine = studio.saved.find((s) => s.motion.name === word || s.id === word) ?? null;
    const named = clips.find((c) => c.id === word) ?? (mine ? null : clips.find((c) => alike(c.id, word)) ?? null);
    const other = named || mine ? null : studio.saved.find((s) => alike(s.motion.name, word)) ?? null;
    const last = named || mine || other ? null : clips.find((c) => alike(c.name, word)) ?? null;
    const clip = named ?? last;
    if (clip) return { name: clip.name, motion: () => library.read(clip.id), rig: () => library.rig };
    const kept = mine ?? other;
    if (kept) return { name: kept.motion.name, motion: () => kept.motion, rig: () => rigOf(kept) };
    throw new Error(`There is no animation called "${word}".${hint(word, [...studio.saved.map((s) => s.motion.name), ...clips.map((c) => c.id)])} Look for one with search.`);
  };
  /** The same, moved onto the character on the stage. */
  const readMotion = (word: string) => motionFor(studio.character, word);
  const savedCharacters = () => store.all("characters");
  const findCharacter = async (word: string | undefined): Promise<Character> => {
    if (!word || word === studio.character.id || word === studio.character.name) return studio.character;
    const all = await characters(store);
    const found = all.find((c) => c.id === word || c.name === word) ?? all.find((c) => alike(c.name, word));
    if (found) return found.load();
    const waiting = (await savedCharacters()).find((c) => c.waiting && alike(shownName(c), word));
    if (waiting) throw new Error(waiting.waiting === "Needs a skeleton" ? `"${word}" has no skeleton yet. Give it one with move_joints.` : `The bones of "${word}" are not understood yet. Use pair_bones first.`);
    throw new Error(`There is no character called "${word}".${hint(word, all.map((c) => c.name))} There are: ${few(all.map((c) => c.name))}.`);
  };
  /** A character that was brought in, by name. Without one, the one that waits for this, or else the one on the stage. */
  const findSaved = async (word: string | undefined, waiting: (c: SavedCharacter) => boolean): Promise<SavedCharacter> => {
    const all = await savedCharacters();
    const found = word ? all.find((c) => c.id === word || shownName(c) === word) ?? all.find((c) => alike(shownName(c), word)) : all.find(waiting) ?? all.find((c) => c.id === studio.character.id);
    if (found) return found;
    throw new Error(word ? `No imported character is called "${word}".${hint(word, all.map(shownName))}` : "This is about a character that was brought in, and none is on the stage. Say which one.");
  };

  const faceNow = () => { const { face } = studio.character.source; if (!face) throw new Error(`${NO_FACE} "Mannequin with a face" has one.`); return face; };
  const jointsIn = (parts: readonly Group[] | undefined): ReadonlySet<number> | null => {
    if (!parts?.length) return null;
    const has = groupsOf(studio.body);
    const no = parts.find((p) => !has.includes(p));
    if (no) throw new Error(`${studio.character.name} has no ${GROUP_NAMES[no].toLowerCase()} that can move by itself. It has: ${has.join(", ")}.`);
    return new Set(parts.flatMap((p) => [...jointsOf(studio.body, p)]));
  };
  const partNames = (parts: readonly Group[]) => parts.map((p) => GROUP_NAMES[p].toLowerCase()).join(", ");

  const contact = async (frames: readonly number[], from: From, close?: NonNullable<Parameters<typeof lookSheet>[3]>["close"], size?: number): Promise<Blob> => {
    if (from === "screen") return jpeg(lookScreen(studio, view, frames, size));
    return jpeg(lookSheet(studio, view, frames.map((frame) => ({ frame, label: String(frame), from })), { ...(close && { close }), ...(size && { size }) }));
  };
  const spread = (n: number) => {
    const { last } = studio;
    // The last frame of a loop is its first again.
    const end = studio.motion.loop && last > 1 ? last - last / n : last;
    return [...new Set(Array.from({ length: n }, (_, i) => Math.round(n === 1 ? last / 2 : (end * i) / (n - 1))))];
  };

  // Bringing in ---------------------------------------------------------------------------------
  /** Each bone with the one it hangs from and its place, since names alone may say nothing. */
  const bonesOf = (rig: Rig) => {
    const rest = new Pose(rig);
    const places = rig.bones.map((_, i) => rest.getWorldPos(i));
    const [low, high] = [Math.min(...places.map((p) => p.y)), Math.max(...places.map((p) => p.y))];
    const cm = (v: number) => Math.round((v * 180) / (high - low || 1));
    return rig.bones.slice(0, 220).map((b, i) => `${b.name}${b.parent < 0 ? "" : ` < ${rig.bones[b.parent]!.name}`} (${cm(places[i]!.x)}, ${cm(places[i]!.y - low)}, ${cm(places[i]!.z)})`).join("; ") + (rig.size > 220 ? `; and ${rig.size - 220} more` : "");
  };
  /** Answers the importer's questions without a person, and remembers what is worth telling. */
  const alone = (asked: Asked, only: readonly string[] = [], plan: RigPlan = {}, four = false) => {
    const rigged: RiggedAlone[] = [];
    const beasts: Beast[] = [];
    const pairing: { name: string; rig: Rig; parts: Parts }[] = [];
    const ways: Ways = {
      async choose(all) {
        const named = only.length ? all.filter((p) => only.some((w) => p.path.toLowerCase().includes(w.toLowerCase()))) : all;
        const better = twinsIn(named);
        const wanted = named.filter((p) => !better(p));
        if (!wanted.length) throw new Error(`No file here has ${only.map((w) => `"${w}"`).join(" or ")} in its name. There are: ${few(all.map((p) => p.path), 60)}.`);
        if (wanted.length > 60) throw new Error(`This holds ${wanted.length} characters and animations. Choose with \`only\`. The first ones: ${few(wanted.map((p) => p.path), 60)}.`);
        return wanted;
      },
      async pair({ name, source, parts }) { pairing.push({ name, rig: source.rig, parts }); return "keep"; },
      bare: async () => "make",
      clothed: async () => "keep",
      async rig(what, before) {
        if (four || before?.rigged?.beast) {
          const made = await beastAlone(what, plan, before, (done, text) => asked.progress?.(done, text));
          beasts.push(made.found);
          return made.character;
        }
        const made = await rigAlone(studio, what, plan, before, (done, text) => asked.progress?.(done, text));
        rigged.push(made);
        return made.character;
      },
      change: (label, job) => change(asked, label, job),
      working: (total) => ({ on: (n, name) => { asked.signal?.throwIfAborted(); asked.progress?.(n / total, name); }, stopped: () => Boolean(asked.signal?.aborted), close: () => {} }),
    };
    return { ways, rigged, pairing, beasts };
  };
  /** Shows a new skeleton: where its joints are from two sides, and what the skin does in hard poses. */
  const tellRig = async (made: RiggedAlone): Promise<{ text: string; picture: Blob }> => {
    const at = (side: "l" | "all") => new Map(MARKS.filter((m) => side === "all" || !m.endsWith("_r")).map((m) => [m, new Vector3(...made.marks[m])]));
    const poses = stretchStops().map((s) => ({ ...s, from: "front" as const }));
    const cells: Cell[] = [{ frame: 0, label: "Joints, from the front", from: "front", dots: at("all") }, { frame: 0, label: "Joints, from its left", from: "left", dots: at("l") }, ...poses];
    const picture = await jpeg(lookSheet(studio, view, cells, { motion: stretches(studio.rig), size: 420 }));
    const places = Object.entries(made.marks).map(([m, p]) => `${m} [${(p as readonly number[]).map((v) => said(v)).join(", ")}]`).join(", ");
    return { picture, text: `${made.sure ? "" : "It does not look much like a body with two arms and two legs. If it is a thing to hold, bring it in again with `as` set to prop. If it is a body, check that it stands upright and faces you. "}${made.fingers ? `It has ${made.fingers} fingers that bend. ` : "No separate fingers were found, so its hands close as mittens. "}${made.doubts.length ? `${made.doubts.length > 6 ? "Not sure about much of it, so check every joint" : `Least sure about: ${made.doubts.join(", ")}`}. ` : ""}Look at the picture: the dots must be inside the joints, and the skin must not tear in the test poses. If one is wrong, use move_joints. Joints in metres: ${places}.` };
  };
  const tellBeast = async (found: Beast): Promise<{ text: string; picture: Blob }> => ({
    text: `${found.sure ? "" : "Four legs, a back and a head were not seen clearly. Check that it stands upright and looks forward; if not, use move_joints with quarter_turns. "}It has the skeleton of a four-legged animal, ${said(found.shape.hip)} m high at the hips. Its walk, trot and gallop are in My animations, and the walk is on the stage. Look at the picture: when a joint is wrong, the user can move it under Characters, Move its joints.`,
    picture: await contact(spread(4), "left"),
  });
  const tellRows = (rows: readonly Row[], left: readonly { path: string; why: string }[]): string => [
    ...rows.map((r) => {
      const notes = r.notes.map((n) => (n.kind === "found" ? n.text : `${n.kind === "fixed" ? "Put right" : "Missing"}: ${n.text}`)).join(" ");
      const head = { character: `Character "${r.name}" is in.`, motions: `Animations from "${r.name}".`, waiting: `Character "${r.name}" is kept, but it cannot move yet.`, failed: `"${r.name}" was left out.` }[r.kind];
      const wait = r.kind === "waiting" ? (r.character!.waiting === "Needs a skeleton" ? " It has no skeleton: give it one with move_joints." : " Its bones are not understood: use pair_bones.") : "";
      return `${head}${wait}${notes && ` ${notes}`}${r.added.length ? ` Kept in My animations: ${few(r.added.map((m) => `"${m.name}" (${m.frames} frames)`), 25)}.` : ""}${r.more ? ` Its file holds ${r.more} animations. To get them, run take_animations with character "${r.name}".` : ""}`;
    }),
    ...(left.length ? [`Not used: ${few(left.map((l) => `${l.path} (${l.why})`), 6)}.`] : []),
  ].join("\n");

  // Animals -------------------------------------------------------------------------------------
  let animal: { kind: string; size: number; color: string; set: GaitSettings; on: Character } | null = null;
  // The scene an AI set up last, so it can move the camera without naming everyone again.
  let stagedFor: Scene | null = null;
  // The shots made here on request. Only these may be taken again in their place, since the old picture is gone then.
  const ownShots = new Set<string>();

  const giveOut = (made: Given): Answer => ({ text: `${made.what} as ${made.name}.${made.wrong.length ? ` When it was opened again it did not match: ${made.wrong.join(" ")} Tell the user.` : !/\.(mp4|webm|zip)$/.test(made.name) ? " Opened again, it matches what is in Limber." : ""}`, files: [made] });
  const file = (data: Blob, name: string): Made => ({ data, name });

  return {
    // Know --------------------------------------------------------------------------------------
    async get_state() {
      const { character, motion, rig, body, held } = studio;
      const saved = await savedCharacters();
      const own = saved.find((c) => c.id === character.id);
      const rest = new Pose(rig);
      const tall = body.fourLegged ? "" : `, about ${said(rest.getWorldPos(body.need("head")).y * 1.1)} m tall`;
      const waiting = saved.filter((c) => c.waiting);
      const steps = studio.steps.slice(0, 5);
      const carried = (["r", "l"] as const).flatMap((s) => (held[s] ? [`${hands.kinds.find(([id]) => id === held[s]!.kind)?.[1] ?? "something"} in the ${s === "r" ? "right" : "left"} hand`] : []));
      const drawn = studio.layers.flatMap((l) => {
        const frames = [...l.rot.values(), ...l.pos.values(), ...l.face.values()].flat().map((k) => k.frame);
        return frames.length ? [`"${l.name}" (frames ${Math.min(...frames)} to ${Math.max(...frames)}, strength ${said(l.weight)}${l.mute ? ", muted" : ""})`] : [];
      });
      return [
        `Character: ${character.name}, ${character.shape ? "a four-legged animal built here" : own?.rigged ? "its skeleton was made here" : own ? "with its own skeleton" : "comes with Limber"}, ${rig.size} bones${tall}.`,
        `Animation: "${motion.name}", ${lengthOf(motion)} at ${motion.fps} frames a second${motion.loop ? ", loops" : ""}. The screen shows frame ${Math.round(studio.frame)}${studio.playing ? " and is playing" : ""}.`,
        drawn.length ? `Layers over it: ${drawn.join(", ")}.` : "No layers over it.",
        character.source.face ? `Face: ${character.source.face.shaped ? `${character.source.face.has.size} of the 52 standard shapes` : "no shapes, but its jaw or eyes turn"}. set_face works.` : "Face: none, so set_face cannot be used.",
        ...(carried.length ? [`Holds: ${carried.join(" and ")}.`] : []),
        steps.length ? `Undo takes back: ${steps.map((s) => `"${s.label}"${s.by ? ` by ${s.by}` : " by the user"}`).join(", then ")}.` : "Nothing to undo.",
        `Kept in Limber: ${count(studio.saved.length, "animation")}, ${count(saved.length, "imported character")}, ${count(board.shots.length, "storyboard shot")}.`,
        ...(waiting.length ? [`Cannot move yet: ${waiting.map((c) => `"${shownName(c)}" (${c.waiting!.toLowerCase()})`).join(", ")}.`] : []),
        ...(studio.preview ? ["The user is trying something out that is not kept yet. The stage cannot be changed until they keep or discard it."] : []),
        hidden ? "Limber runs hidden, so the user sees nothing of this. Results reach them as files." : "The user sees the stage in Limber as you change it.",
      ].join("\n");
    },
    async search({ words = "", kind = "animations" }) {
      const asked = words.split(/[\s_,]+/).filter(Boolean);
      const pickOut = <T>(all: readonly T[], text: (t: T) => string, line: (t: T) => string) => {
        if (!asked.length) return `All ${all.length}:\n${all.slice(0, 120).map(line).join("\n")}`;
        const by = all.map((t) => { const found = asked.map((w) => finds(w, text(t))).filter(Boolean); return { t, many: found.length, close: found.reduce((a, b) => a + b, 0) }; });
        const best = Math.max(0, ...by.map((x) => x.many));
        const hit = by.filter((x) => best && x.many === best).sort((a, b) => b.close - a.close);
        if (!hit.length) return `Nothing fits "${words}". Try one plain word, or leave the words out to see everything.`;
        const about = [best < asked.length && `fitting ${best} of ${asked.length} words`, hit[0]!.close < best && "by words that mean about the same"].filter(Boolean).join(", ");
        return `${hit.length} of ${all.length}${about && `, ${about}`}:\n${hit.slice(0, 120).map((x) => line(x.t)).join("\n")}`;
      };
      switch (kind) {
        case "animations": return pickOut([
          ...studio.saved.map((s) => ({ text: s.motion.name, line: `${s.motion.name}: in My animations, ${lengthOf(s.motion)}${s.motion.loop ? ", loops" : ""}` })),
          ...library.index.clips.map((c) => ({ text: `${c.id} ${c.name} ${c.category}`, line: `${c.id}: ${c.name}, ${c.category}, ${((c.frames - 1) / c.fps).toFixed(1)} s${c.loop ? ", loops" : ""}${c.travels > 0.1 ? `, travels ${said(c.travels, 1)} m` : ""}` })),
        ], (a) => a.text, (a) => a.line);
        case "my_animations": return studio.saved.length ? pickOut(studio.saved, (s) => s.motion.name, (s) => `${s.motion.name}: ${lengthOf(s.motion)}${s.motion.loop ? ", loops" : ""}`) : "My animations is empty. `save` keeps what is on the stage there.";
        case "characters": {
          const saved = await savedCharacters();
          return pickOut([{ name: "Mannequin", about: "comes with Limber" }, { name: "Female mannequin", about: "comes with Limber" }, ...saved.map((c) => ({ name: shownName(c), about: c.waiting ? `cannot move yet: ${c.waiting.toLowerCase()}` : c.rigged ? "skeleton made here" : "own skeleton" }))], (c) => c.name, (c) => `${c.name}: ${c.about}`);
        }
        case "props": return pickOut(hands.kinds, ([id, name]) => `${id} ${name}`, ([, name]) => name.toLowerCase());
        case "set_pieces": return pickOut(PIECES, (p) => `${p.id} ${p.name}`, (p) => p.id);
        case "animals": return pickOut(Object.entries(ANIMALS), ([id]) => id, ([id]) => `${id}: gaits ${Object.keys(GAITS).join(", ")}`);
      }
    },

    // Bring in ----------------------------------------------------------------------------------
    async import_files({ as, only }, asked) {
      const files = asked.files ?? [];
      if (!files.length) throw new Error("There is no file at this path.");
      if (as === "prop") {
        const ids = await hands.bring(files);
        const names = hands.kinds.filter(([id]) => ids.includes(id)).map(([, name]) => `"${name}"`);
        return `${count(ids.length, "thing")} to hold: ${names.join(", ")}. Put one in a hand with \`hold\`.`;
      }
      const { ways, rigged, pairing, beasts } = alone(asked, only, {}, as === "four_legged_model");
      const got = await importer.bringFor(files, as === "rigged_character" ? "rigged" : as === "unrigged_model" || as === "four_legged_model" ? "unrigged" : as === "animations" ? "motions" : null, ways);
      if (!got) throw new Error("Nothing was brought in.");
      if (got.project) return `Opened the project ${got.project}. ${onStage()}`;
      const parts = [tellRows(got.rows, got.left)];
      const pictures: Blob[] = [];
      if (rigged[0] && got.rows.length === 1) { const told = await tellRig(rigged[0]); parts.push(told.text); pictures.push(told.picture); }
      if (beasts[0] && got.rows.length === 1) { const told = await tellBeast(beasts[0]); parts.push(told.text); pictures.push(told.picture); }
      for (const p of pairing.slice(0, 2)) parts.push(`Bones of "${p.name}", each with the bone it hangs from and its place as (x, up, z), as if the body were 180 tall. A body that faces +z has its left at +x: ${bonesOf(p.rig)}.\n${Object.keys(p.parts).length ? `Limber's guess so far: ${JSON.stringify(p.parts)}.` : "Limber has no guess."}`);
      parts.push(onStage());
      return { text: parts.join("\n"), pictures };
    },
    async pair_bones({ character, bones }, asked) {
      const c = await findSaved(character, (x) => Boolean(x.waiting) && x.waiting !== "Needs a skeleton");
      let rig: Rig;
      let guess: Parts = {};
      try {
        const read = await readModel(pieceOf(c.path ?? c.name, c.file), piecesOf(c.beside), { parts: c.parts });
        rig = read.source.rig;
        guess = c.parts ?? matchParts(rig).parts;
      } catch (error) {
        if (!(error instanceof NeedsSkeleton) || !error.source) throw error;
        rig = error.source.rig;
        guess = error.matched?.parts ?? {};
      }
      const names = rig.bones.map((b) => b.name);
      const known = [...NEEDED, "neck", ...["l", "r"].flatMap((s) => ["clavicle", "toe", ...["thumb", "index", "middle", "ring", "pinky"].flatMap((f) => [1, 2, 3].map((n) => `${f}${n}`))].map((p) => `${p}_${s}`))];
      const given: Record<string, string> = {};
      for (const [part, bone] of Object.entries(bones)) {
        if (!known.includes(part)) throw new Error(`There is no body part "${part}".${hint(part, known)} These can be given: ${known.join(", ")}.`);
        if (!names.includes(bone)) throw new Error(`There is no bone "${bone}".${hint(bone, names) || ` There are: ${few(names, 80)}.`}`);
        given[part] = bone;
      }
      for (const [part, bone] of Object.entries({ ...given })) {
        const twin = /_[lr]$/.test(part) ? part.replace(/_([lr])$/, (_, s: string) => (s === "l" ? "_r" : "_l")) : null;
        if (!twin || given[twin]) continue;
        const other = twinOf(rig, rig.find(bone));
        if (other >= 0) given[twin] = names[other]!;
      }
      const taken = new Set(Object.values(given));
      const all = withSpineOf(rig, { ...Object.fromEntries(Object.entries(guess).filter(([p, b]) => !given[p] && !taken.has(b) && !p.startsWith("spine"))), ...given });
      const wrong = wrongWith(rig, all);
      if (wrong) { const gaps = NEEDED.filter((p) => !all[p]); throw new Error(`${wrong}${gaps.length ? ` Still needed: ${gaps.join(", ")}.` : ""} So far: ${JSON.stringify(all)}.`); }
      const { ways } = alone(asked);
      const notes = (await importer.pairAs(c, rig, all, ways)).filter((n) => n.kind !== "found");
      return { text: `${shownName(c)} can move now, and others with this skeleton will too.${notes.map((n) => ` ${n.text}`).join("")} Play an animation and take a picture to see that arms, legs and head go the right way. Pairs: ${JSON.stringify(all)}.\n${onStage()}`, pictures: [await contact(spread(4), "three_quarter")] };
    },
    async move_joints({ character, joints, both_sides, quarter_turns, height, four_legs }, asked) {
      const c = await findSaved(character, (x) => x.waiting === "Needs a skeleton");
      if (!c.rigged && !c.waiting) throw new Error(`${shownName(c)} came with its own skeleton, so its joints stay as its maker put them. If they are wrong, import it again with \`as: "unrigged_model"\`.`);
      const plan: RigPlan = { ...(joints && { joints: joints as Partial<Marks> }), ...(both_sides !== undefined && { both: both_sides }), ...(quarter_turns && { turns: quarter_turns }), ...(height && { height }) };
      if (joints && (four_legs || c.rigged?.beast)) throw new Error("The joints of an animal are moved by the user, under Characters, Move its joints. Here it can be turned, given a height, or looked at again.");
      const { ways, rigged, beasts } = alone(asked, [], plan, four_legs);
      const done = await (c.rigged ? importer.rigAgainFor(c, ways) : importer.finishFor(c, { ...ways, pair: async () => "make" }));
      if (!done || !(rigged[0] || beasts[0])) throw new Error("No skeleton was made.");
      const told = beasts[0] ? await tellBeast(beasts[0]) : await tellRig(rigged[0]!);
      return { text: `${shownName(c)} has a new skeleton. ${told.text}\n${onStage()}`, pictures: [told.picture] };
    },

    // See ---------------------------------------------------------------------------------------
    async take_picture({ frames, count: many, from = "three_quarter", close, size }) {
      const which = frames?.map(frameIn) ?? (many ? spread(many) : [Math.round(studio.frame)]);
      const { motion } = studio;
      const seen = from === "screen" ? "as the user sees it" : `from ${{ front: "the front", back: "behind", left: "its left", right: "its right", three_quarter: "the front and its left", back_three_quarter: "behind and its right", top: "above" }[from]}`;
      return { text: `"${motion.name}", ${which.length === 1 ? `frame ${which[0]}` : `frames ${which.join(", ")}`} of 0 to ${motion.frames - 1}, ${seen}. The number under each picture is its frame. ${from === "screen" ? "The squares on the floor are a metre wide." : "The small squares on the floor are 25 cm wide."}`, pictures: [await contact(which, from, close, size)] };
    },
    measure: () => tellMeasured(studio, measure(studio.rig, studio.baked())),

    // Change ------------------------------------------------------------------------------------
    open_animation({ animation }, asked) {
      const motion = readMotion(animation);
      change(asked, `Open ${motion.name}`, () => { studio.frame = 0; studio.open(motion); });
      playNow();
      return onStage();
    },
    async use_character({ character }, asked) {
      const was = studio.now;
      const next = await findCharacter(character);
      if (next === studio.character) return `${next.name} is on the stage already.`;
      change(asked, `Use ${next.name}`, () => studio.wear(next), was);
      return onStage();
    },
    pose({ keys, name = "Pose", fade = 6, whole = false, ease = "smooth" }, asked) {
      const plain: PoseKey[] = keys.map((k) => {
        const parts: Record<string, Change> = {};
        for (const { part, ...rest } of k.parts) parts[part] = { ...parts[part], ...rest };
        return { frame: frameIn(k.frame), parts };
      });
      const layer = poseLayer(studio.rig, studio.motion, studio.layers, plain, { name, fade, whole, ease });
      change(asked, name, () => { studio.setLayers(name, [...studio.layers, layer]); studio.setPlaying(false); studio.seek(plain[0]!.frame); });
      return `Added the layer "${name}" over "${studio.motion.name}". Take a picture of frames ${[...new Set(plain.map((k) => k.frame))].slice(0, 8).join(", ")} to see it. edit_layer makes it weaker or takes it away.`;
    },
    edit_layer({ layer, do: what, strength, frames }, asked) {
      if (what === "merge_all") {
        change(asked, "Merge layers", () => studio.open(studio.baked(), "Merge layers"));
        return "All layers are part of the animation now.";
      }
      const { layers } = studio;
      const used = layers.filter((l) => l.rot.size || l.pos.size || l.face.size);
      const found = layer ? layers.findLast((l) => l.name.toLowerCase() === layer.trim().toLowerCase()) : used.at(-1);
      if (!found) throw new Error(layer ? `There is no layer "${layer}". There are: ${few(used.map((l) => `"${l.name}"`)) || "none"}.` : "There is no layer yet. `pose` makes one.");
      const put = (to: Partial<typeof found>) => layers.map((l) => (l === found ? { ...l, ...to } : l));
      if (what === "delete") {
        const left = layers.filter((l) => l !== found);
        const picked = left.indexOf(layers[studio.layer]!);
        change(asked, `Delete layer ${found.name}`, () => studio.setLayers("Delete layer", left.length ? left : [{ ...found, name: "Edits", rot: new Map(), pos: new Map(), face: new Map() }], Math.max(0, picked)));
        return `The layer "${found.name}" is gone.`;
      }
      if (what === "strength") {
        if (strength === undefined) throw new Error("Give `strength`, from 0 to 1.");
        change(asked, `${found.name}: strength ${said(strength)}`, () => studio.setLayers("Layer strength", put({ weight: strength })));
        return `"${found.name}" works at ${Math.round(strength * 100)}% now.`;
      }
      if (what === "shift") {
        if (!frames) throw new Error("Give `frames`: how many frames later, or less than 0 for earlier.");
        const { last } = studio;
        const all = [...found.rot.values(), ...found.pos.values(), ...found.face.values()].flat().map((k) => k.frame);
        if (!all.length) throw new Error(`"${found.name}" has no keys to move.`);
        if (Math.min(...all) + frames < 0 || Math.max(...all) + frames > last) throw new Error(`Its keys lie on frames ${Math.min(...all)} to ${Math.max(...all)}. Moved by ${frames} they would leave the animation, which has frames 0 to ${last}.`);
        const later = <W, K extends { readonly frame: number }>(m: ReadonlyMap<W, readonly K[]>) => new Map([...m].map(([b, ks]) => [b, ks.map((k) => ({ ...k, frame: k.frame + frames }))] as const));
        change(asked, `Shift ${found.name}`, () => studio.setLayers("Shift layer", put({ rot: later(found.rot), pos: later(found.pos), face: later(found.face) })));
        return `The keys of "${found.name}" are ${Math.abs(frames)} frames ${frames > 0 ? "later" : "earlier"} now.`;
      }
      change(asked, `${what === "mute" ? "Mute" : "Unmute"} ${found.name}`, () => studio.setLayers("Mute layer", put({ mute: what === "mute" })));
      return `"${found.name}" ${what === "mute" ? "is muted" : "works again"}.`;
    },
    reshape(set, asked) {
      const base = studio.baked();
      const { last } = studio;
      const look = set.manner ? LOOKS[set.manner]! : null;
      const plain = asItIs(base);
      const only = ["manner", "arms", "back", "head", "legs", "lean", "head_down", "arms_out", "crouch", "feet_apart", "direction"] as const;
      if (set.keep_rest && (set.speed ?? 1) === 1 && !set.hold) throw new Error("`keep_rest` needs `speed`, `hold` or both: the first and last frame say where, and these say what. To change the pose on some frames only, use pose with those frames.");
      if (studio.body.fourLegged && only.some((k) => set[k] !== undefined)) throw new Error("For an animal, reshape changes the timing only. make_animal changes how it moves.");
      const { amounts, posture } = look ?? plain;
      const made = reshape(studio.rig, base, {
        from: Math.min(set.from ?? 0, last), to: Math.min(set.to ?? last, last), speed: set.speed ?? look?.speed ?? 1, reverse: set.reverse ?? false, rest: set.keep_rest ?? false, hold: set.hold ?? 0,
        amounts: { arms: set.arms ?? amounts.arms, back: set.back ?? amounts.back, head: set.head ?? amounts.head, legs: set.legs ?? amounts.legs },
        posture: { lean: set.lean ?? posture.lean, head: set.head_down ?? posture.head, arms: set.arms_out ?? posture.arms, crouch: set.crouch ?? posture.crouch, feet: set.feet_apart ?? posture.feet },
        direction: DIRECTIONS.find(([, n]) => n === set.direction)?.[0] ?? 0,
      });
      if (made === base) throw new Error("Nothing changes with this. Give at least one setting.");
      const what = [set.manner, set.direction && `going ${set.direction}`].filter(Boolean).join(", ");
      const name = what ? `${base.name} ${what}`.replace(" going", "") : base.name;
      change(asked, what ? `Reshape: ${what}` : "Reshape", () => studio.open({ ...made, name }));
      return onStage();
    },
    add_weight(set, asked) {
      const base = studio.baked();
      const made = giveWeight(studio.rig, base, { ...NO_WEIGHT, pin: set.stop_sliding ?? false, loop: set.close_loop ?? false, still: set.in_place ?? false, smooth: set.smooth ?? 0, jumps: set.real_jumps ?? 0, follow: set.follow_through ?? 0, kilograms: set.kilograms ?? NO_WEIGHT.kilograms });
      if (made === base) throw new Error("Nothing changes with this. Say what to do, such as `stop_sliding: true`.");
      const before = measure(studio.rig, base);
      change(asked, "Give it weight", () => studio.open(made));
      const after = measure(studio.rig, studio.motion);
      const slide = (m: Measured) => Math.max(0, ...m.steps.map((s) => s.slides));
      return `${onStage()}${set.stop_sliding ? ` The feet slid ${slide(before).toFixed(1)} cm at most and slide ${slide(after).toFixed(1)} cm now.` : ""}${set.close_loop ? ` Its ends were ${before.seam.toFixed(1)} cm apart and are ${after.seam.toFixed(1)} cm apart now.` : ""}`;
    },
    join({ animations, name }, asked) {
      const steps = animations.map((a) => ({ motion: a.animation.toLowerCase() === "stage" ? studio.baked() : readMotion(a.animation), over: a.overlap ?? 8, times: a.times ?? 1 }));
      const made = joinAll(studio.rig, steps.map((s) => ({ ...s, over: Math.min(s.over, s.motion.frames - 1) })))!;
      let at = 0;
      const parts = steps.map((s, i) => { const from = at; at += (s.motion.frames - 1) * s.times - (i ? Math.min(s.over, s.motion.frames - 1) : 0); return `${s.motion.name} from about frame ${Math.max(0, from)}`; });
      change(asked, "Join animations", () => { studio.frame = 0; studio.open(name ? { ...made, name } : made); });
      return `${onStage()} In order: ${parts.join(", ")}.`;
    },
    async fall({ frame, pushed_from, push = 1.6, land, part = "chest", stiffness = 0.15, seconds = 3, get_up = true, kilograms = 75 }, asked) {
      people("Falling");
      const was = studio.now;
      const from = frameIn(frame ?? Math.round(studio.frame));
      const base = studio.baked();
      const pose = studio.poseAt(from, new Pose(studio.rig));
      const sides = ["front", "front left", "left", "back left", "back", "back right", "right", "front right"];
      const angle = sides.indexOf(pushed_from ?? (land === "front" ? "back" : land === "side" ? "left" : "front")) * 45 * RAD;
      const direction = new Vector3(-Math.sin(angle), 0, -Math.cos(angle)).applyAxisAngle(new Vector3(0, 1, 0), standing(studio.body, pose).yaw);
      const bone = { chest: "chest", head: "head", hips: "pelvis", upper_arm_l: "upperarm_l", upper_arm_r: "upperarm_r", upper_leg_l: "thigh_l", upper_leg_r: "thigh_r" }[part];
      asked.progress?.(0.2, "Working out the fall");
      await breathe();
      const how = { from, length: Math.round(seconds * base.fps), keepPose: stiffness, follow: false, kilograms, push: { part: bone, direction, speed: push } };
      const found = land ? await fallOnto(studio.rig, base, how, land, async () => { await breathe(); asked.signal?.throwIfAborted(); }) : null;
      if (land && !found) throw new Error(`No push close to this one makes it land on its ${land}. The stage was left as it is. Try another \`frame\`, \`part\` or side.`);
      let made = found?.motion ?? await simulateFall(studio.rig, base, how);
      const landed = lyingOn(studio.rig, made);
      const rises = get_up && landed === "back";
      if (rises) made = getUp(studio.rig, made, studio.libraryMotion("LayToIdle"));
      change(asked, "Fall", () => { studio.open(made); studio.seek(Math.max(0, from - 10)); }, was);
      return `${onStage()} It goes limp on frame ${from} and lands on its ${landed}.${found && found.tries > 1 ? ` For that, the push was ${said(found.push, 1)} m/s and the stiffness ${said(found.stiffness)}.` : ""}${rises ? " Then it gets up." : get_up && landed !== "back" ? " Getting up starts from the back, so it stays down. To have it land there, undo and add \`land: \"back\"\`." : ""}`;
    },
    hold({ thing, hand = "right", both_hands, closed, move, turn }, asked) {
      people("Holding something");
      const side = hand === "right" ? "r" : "l";
      const none = /^(nothing|none)$/i.test(thing.trim());
      const word = thing.trim().toLowerCase();
      const kind = none ? null : hands.kinds.find(([id, name]) => id === word || name.toLowerCase() === word) ?? null;
      if (!none && !kind) throw new Error(`There is no "${thing}" to hold. There are: ${hands.kinds.map(([, n]) => n.toLowerCase()).join(", ")}. Others can be brought in with import_files and \`as: "prop"\`.`);
      const now = studio.held[side];
      const offset = now && now.kind === kind?.[0] ? now.offset : NO_OFFSET;
      const three = (v: readonly number[] | undefined, was: readonly [number, number, number]) => (v ? [v[0]!, v[1]!, v[2]!] as const : was);
      let grip = hands.with(side, kind?.[0] ?? null, { offset: { move: three(move, offset.move), turn: three(turn, offset.turn) }, ...(closed !== undefined && { closed }) });
      if (both_hands && kind) {
        if (!hands.second(kind[0])) throw new Error(`The ${kind[1].toLowerCase()} is made for one hand.`);
        const free = side === "r" ? "l" : "r";
        if (grip[free]) throw new Error(`The ${free === "r" ? "right" : "left"} hand holds something already. Empty it first.`);
        grip = { ...grip, both: side };
      } else if (both_hands === false) grip = { ...grip, both: null };
      const label = kind ? `Hold ${kind[1]}` : "Empty the hand";
      const opens = hands.open() !== studio.motion;
      change(asked, label, () => hands.hold(label, grip));
      return kind ? `The ${kind[1].toLowerCase()} is in its ${hand} hand${grip.both ? ", and the other hand holds it too" : ""}. Take a picture with \`close: "hand_${side}"\` to check the grip.` : `The ${hand} hand is empty.${now && !opens ? " Its fingers stay as they are in the animation." : ""}`;
    },
    make_animal(set, asked) {
      const { animal: kind } = set;
      const same = animal && animal.on === studio.character && animal.kind === kind ? animal : null;
      const size = set.size ?? same?.size ?? 1;
      const color = set.color ?? same?.color ?? ANIMALS[kind]!.coat;
      if (!CSS.supports("color", color)) throw new Error(`"${color}" is not a color. Use one like #8a5a3b.`);
      const old = same?.set ?? NATURAL;
      const gait: GaitSettings = {
        gait: set.gait ?? old.gait, stride: set.stride ?? old.stride, tempo: set.tempo ?? old.tempo, lift: set.lift ?? old.lift, bounce: set.bounce ?? old.bounce, sway: set.sway ?? old.sway,
        crouch: set.creep ?? old.crouch, head: set.head ?? old.head, tail: set.tail ?? old.tail, travel: set.travel ?? old.travel, strides: set.strides ?? old.strides,
      };
      const natural = ANIMALS[kind]!;
      const shape = { ...natural, coat: color };
      for (const k of ["hip", "shoulder", "length", "chest", "belly", "rump", "neck", "head", "ears", "tail", "tailThick", "leg"] as const) shape[k] *= size;
      let on = studio.character;
      if (!same || size !== same.size || color !== same.color) { const model = buildAnimal(shape); on = { id: `animal-${kind}`, name: shape.name, model, source: readRig(model), shape }; }
      const made = gaitMotion(on.source.rig, shape, gait);
      change(asked, `${natural.name}: ${GAITS[gait.gait].name.toLowerCase()}`, () => { studio.frame = 0; if (on !== studio.character) studio.wear(on, made.motion); else studio.open(made.motion); });
      playNow();
      animal = { kind, size, color, set: gait, on };
      return `${onStage()}${made.speed ? ` It goes ${said(made.speed, 1)} m a second. ${gait.travel ? "" : "It moves on the spot: move it at this speed in a game and its feet will not slide."}` : ""}`;
    },
    mirror(_, asked) {
      change(asked, "Mirror", () => studio.open(mirrored(studio.rig, studio.baked())));
      return onStage();
    },
    async walk_path({ path, name = "Walk a path" }, asked) {
      people("Walking a path");
      const was = studio.now;
      await breathe();
      const moves = new Map(MOVES.filter(([id]) => path.some((p) => p.then === id)).map(([id, clip]) => [id, studio.libraryMotion(clip)] as const));
      const made = walkPath(studio.rig, [studio.libraryMotion("Idle_Loop"), studio.libraryMotion("Walk_Loop"), studio.libraryMotion("Jog_Fwd_Loop")], moves, path, name);
      change(asked, name, () => { studio.frame = 0; studio.open(made); }, was);
      return onStage();
    },
    new_animation({ name = "New animation", frames = 31, fps = 30, loop = true, start = "standing" }, asked) {
      change(asked, `New animation ${name}`, () => studio.startNew(name, frames, fps, loop, firstPose(studio, start)));
      return `"${name}" holds one pose on all its ${frames} frames (0 to ${frames - 1}). Pose it with \`pose\` and \`whole: true\`.${loop ? ` For a loop, give frame 0 and frame ${frames - 1} the same key.` : ""}`;
    },
    use_on_part({ animation, parts, fade = 0 }, asked) {
      const over = readMotion(animation);
      const where = partNames(parts);
      change(asked, `${over.name} on ${where}`, () => studio.open({ ...onlyPart(studio.rig, studio.baked(), over, jointsIn(parts)!, fade), name: `${studio.motion.name}, ${over.name.toLowerCase()}` }));
      playNow();
      return `The ${where} now does "${over.name}" while the rest goes on. ${onStage()}`;
    },
    lay_out({ strips, name }, asked) {
      const stageNow = studio.baked();
      const made = strips.map((s): Strip => {
        const motion = s.animation.trim().toLowerCase() === "stage" ? stageNow : readMotion(s.animation);
        const end = motion.frames - 1;
        if ((s.from ?? 0) >= (s.to ?? end) && end > 0 || (s.to ?? 0) > end) throw new Error(`"${motion.name}" has frames 0 to ${end}, so \`from\` ${s.from ?? 0} and \`to\` ${s.to ?? end} do not work.`);
        return stripOf(motion, s.at, { ...(s.from !== undefined && { from: s.from }), ...(s.to !== undefined && { to: s.to }), speed: s.speed ?? 1, times: s.times ?? 1, joints: s.parts ? [...jointsIn(s.parts)!] : null, fade: s.fade ?? 6 });
      });
      change(asked, name ?? "Lay out animations", () => { studio.setStrips("Lay out animations", made); if (name) studio.open({ ...studio.motion, name }); studio.keepStrips(made); studio.seek(0); });
      playNow();
      return `${count(made.length, "strip")} on the timeline. ${onStage()} Take a picture where one goes over into the next.`;
    },
    tween({ kind, amount, frame, parts }, asked) {
      const at = frameIn(frame ?? Math.round(studio.frame));
      const { from, to } = studio.round(at);
      change(asked, `${TWEEN_NAMES[kind][0]} on frame ${at}`, () => {
        studio.setPlaying(false);
        studio.seek(at);
        const joints = jointsIn(parts) ?? everyJoint(studio.rig);
        studio.keyPose(TWEEN_NAMES[kind][0], tweened(studio, kind, amount, at, joints), joints);
      });
      return `Keyed frame ${at}, between ${from} and ${to}. Take a picture of frames ${from}, ${at}, ${to} to compare.`;
    },
    shift_time({ frames, parts }, asked) {
      change(asked, "Shift in time", () => studio.open(shiftTime(studio.rig, studio.baked(), jointsIn(parts), frames)));
      return `${parts ? `The ${partNames(parts)} now moves` : "All of it moves"} ${Math.abs(frames)} frames ${frames < 0 ? "earlier" : "later"}.`;
    },
    hold_frames({ every, parts }, asked) {
      change(asked, `Hold ${every} frames`, () => studio.open(holdFrames(studio.rig, studio.baked(), every, jointsIn(parts))));
      return `Every pose is held for ${every} frames.`;
    },
    make_keys({ near = 1.5 }, asked) {
      let n = 0;
      change(asked, "Turn into keys", () => { n = intoKeys(studio, near); });
      return `The animation is ${n} keys in one layer now, at most ${near}° off what it was.`;
    },
    clean_keys({ near = 0.2 }, asked) {
      let text = "";
      change(asked, "Clean keys", () => { text = cleanUp(studio, near); });
      return text;
    },
    set_face({ keys }, asked) {
      const { has } = faceNow();
      const names = new Map(FACE.map((n, i) => [n.toLowerCase(), i]));
      const missing = new Set<string>();
      change(asked, "Set the face", () => {
        studio.setPlaying(false);
        for (const { frame, expression = "neutral", strength = 1, shapes } of keys) {
          const face = expressionOf(expression as Expression, strength);
          for (const [name, v] of Object.entries(shapes ?? {})) {
            const at = names.get(name.toLowerCase().replace(/[_\s]/g, ""));
            if (at === undefined) throw new Error(`There is no face shape "${name}". Names are such as jawOpen, mouthSmileLeft and browInnerUp.`);
            if (!has.has(at)) missing.add(FACE[at]!);
            face[at] = v;
          }
          keyFace(studio, face, "Set the face", frameIn(frame));
        }
      });
      return `${count(keys.length, "face key")} on frame ${few(keys.map((k) => String(k.frame)))}.${missing.size ? ` This character has no ${few([...missing])}.` : ""} Take a picture with close: "head" to see it.`;
    },
    blink({ every = 3.5 }, asked) {
      change(asked, "Let it blink", () => blinkBySelf(studio, every));
      return "It blinks by itself now, in the layer \"Blinking\".";
    },
    look_at({ what, point }, asked) {
      if (!what && !point) throw new Error("Say what the eyes follow, or give a point.");
      change(asked, "Eyes follow", () => followWith(studio, point ? ([point[0]!, point[1]!, point[2]!] as const) : (what as LookAt)));
      return what === "ahead" && !point ? "The eyes look where the head looks." : "The eyes follow it, in the layer \"Eyes\".";
    },
    speak({ strength = 1 }, asked) {
      change(asked, "Speak with the sound", () => speakWith(studio, room.media, strength));
      return "The lips move with the sound, in the layer \"Speaking\".";
    },
    async animate_from_video({ files: _, from = 0, to, person, hands, face, calm, hold_feet, on_the_spot, camera_down, everyone, name }, asked) {
      const [file] = asked.files ?? [];
      if (!file) throw new Error("There is no video at this path.");
      if (to !== undefined && to <= from) throw new Error("`to` has to be larger than `from`.");
      const data = await file.open();
      const { fromVideo } = await import("./video");
      const called = name ?? file.path.split("/").at(-1)!.replace(/\.\w+$/, "");
      const all = await fromVideo(studio, data, called, { from, to: to ?? from + 20, who: person as [number, number] | undefined, everyone, hands, face, calm, feet: hold_feet, spot: on_the_spot, tilt: camera_down }, asked.signal, (part) => asked.progress?.(part, `Reading the video, ${Math.round(part * 100)}%`));
      const { motion, doubts, seen } = all[0]!;
      if (all.length > 1) await studio.keep(all.map((p) => p.motion));
      change(asked, "Animate from a video", () => studio.open(motion));
      const faces = seen.frames.filter((f) => f.face).length;
      return [...(all.length > 1 ? [`${all.length} people were found. Each is in My animations: ${all.map((p) => `"${p.motion.name}"`).join(", ")}, counted from the left. The first is on the stage.`] : []), `"${motion.name}" is on the stage: ${motion.frames} frames at ${motion.fps} a second. The hands were seen on ${seen.frames.filter((f) => f.hands.l || f.hands.r).length} frames, the face on ${faces}.`,
        doubts.length ? `Not sure on: ${few(doubts.map((d) => `${d.what.toLowerCase()} ${d.from} to ${d.to}`), 20)}. Look at these.` : "Everything could be seen well."].join("\n");
    },
    async save_pose({ name, what = "body", frame }) {
      await savePose(studio, name, what, frameIn(frame ?? Math.round(studio.frame)));
      return `Kept the pose "${name}". use_pose puts it on a frame.`;
    },
    async use_pose({ name, frame, hand, flip }, asked) {
      const all = await store.all("poses");
      const found = all.find((p) => p.name === name) ?? all.find((p) => alike(p.name, name));
      if (!found) throw new Error(all.length ? `There is no pose "${name}".${hint(name, all.map((p) => p.name))} There are: ${few(all.map((p) => p.name))}.` : "No poses are kept yet. save_pose keeps one.");
      const at = frameIn(frame ?? Math.round(studio.frame));
      change(asked, `Pose ${found.name}`, () => { studio.setPlaying(false); studio.seek(at); usePose(studio, found, { ...(hand && { hand: hand === "left" ? "l" : "r" }), ...(flip && { flip }) }); });
      return `"${found.name}" is on frame ${at} now.`;
    },
    async mark({ animation, favorite, tags }) {
      const clip = library.index.clips.find((c) => c.id === animation || alike(c.id, animation)) ?? library.index.clips.find((c) => alike(c.name, animation));
      const own = studio.saved.find((s) => s.motion.name === animation || s.id === animation) ?? (clip ? undefined : studio.saved.find((s) => alike(s.motion.name, animation)));
      const id = own?.id ?? clip?.id;
      if (!id) { findMotion(animation); throw new Error(`There is no animation called "${animation}".`); }
      const mark = await markAnimation(studio, id, { star: favorite, tags });
      return `"${own?.motion.name ?? clip!.name}" is ${mark.star ? "a favorite" : "no favorite"}${mark.tags.length ? ` with the tags ${mark.tags.join(", ")}` : " and has no tags"}.`;
    },
    paint({ surface, color, rough, metal, glow, solid, as_it_came }, asked) {
      const { model } = studio.character;
      const all = surfacesOf(model).map((s) => s.name);
      const tell = () => `Surfaces of ${studio.character.name}: ${all.map((n) => { const c = coatOf(model, studio.now.paint, n); return `"${n}" ${c.color}${c.picture ? " with a picture" : ""}, rough ${said(c.rough)}, metal ${said(c.metal)}, solid ${said(c.solid)}`; }).join("; ") || "none"}.`;
      const names = surface ? [all.find((n) => n === surface) ?? all.find((n) => alike(n, surface))] : all;
      if (names.some((n) => !n)) throw new Error(`There is no surface "${surface}".${hint(surface!, all)} ${tell()}`);
      for (const c of [color, glow]) if (c && !/^#[0-9a-f]{6}$/i.test(c)) throw new Error(`"${c}" is no color. Write it like #a03020.`);
      const coat = { ...(color && { color }), ...(rough !== undefined && { rough }), ...(metal !== undefined && { metal }), ...(glow && { glow }), ...(solid !== undefined && { solid }) };
      if (!as_it_came && !Object.keys(coat).length) return tell();
      const paint = { ...studio.now.paint };
      for (const n of names as string[]) { if (as_it_came) delete paint[n]; else paint[n] = { ...paint[n], ...coat }; }
      change(asked, as_it_came ? "Surfaces as they came" : "Change surfaces", () => studio.setPaint("Change surfaces", paint));
      return tell();
    },
    undo({ steps = 1 }, asked) {
      const back: string[] = [];
      while (back.length < steps && studio.undoStep) {
        // What a person did is theirs to take back.
        if (asked.by && !studio.undoStep.by) { if (!back.length) throw new Error(`The last change, "${studio.undoStep.label}", was made by the user. Ask them before it is taken back.`); break; }
        back.push(studio.undoStep.label);
        studio.undo();
      }
      return back.length ? `Took back: ${back.join(", ")}.${asked.by ? ` ${onStage()}` : ""}` : "There is nothing to undo.";
    },
    redo({ steps = 1 }) {
      const on: string[] = [];
      while (on.length < steps && studio.redoStep) { on.push(studio.redoStep.label); studio.redo(); }
      return on.length ? `Did again: ${on.join(", ")}.` : "There is nothing to do again.";
    },

    // Make --------------------------------------------------------------------------------------
    async make_sprites({ directions = 8, camera = 30, size = 128, every = 3 }, asked) {
      if (![1, 4, 8, 16].includes(directions)) throw new Error("`directions` can be 1, 4, 8 or 16.");
      const motion = inPlace(studio.rig, studio.baked());
      const plan = planSheet(motion, every, directions, size);
      const canvas = await drawSheet(view, studio, motion, plan, camera * RAD, (done) => { asked.signal?.throwIfAborted(); asked.progress?.(done, "Drawing"); });
      const name = fileName(`${motion.name} sprites`);
      return { text: `A sheet of ${plan.width} by ${plan.height} pixels: ${plan.frames.length} pictures in ${count(directions, "direction")}, a row each, starting with the one that faces the camera. Play it at ${said(motion.fps / every, 1)} pictures a second.`, pictures: [await jpeg(smaller(canvas))], files: [file(await sheetFile(canvas, plan, motion, name), `${name}.zip`)] };
    },
    async make_shot(set, asked) {
      const instead = set.replaces === undefined ? undefined : board.shots[set.replaces - 1];
      if (set.replaces !== undefined && !instead) throw new Error(`There is no shot ${set.replaces}. The storyboard has ${count(board.shots.length, "shot")}.`);
      if (instead && !ownShots.has(instead.id)) throw new Error(`Shot ${set.replaces} was there before you, so it stays. Make this one without \`replaces\`, and offer to delete the other.`);
      const shot = newShot();
      Object.assign(shot, { size: set.shows ?? shot.size, level: set.level ?? shot.level, around: set.around ?? shot.around, roll: set.tip ?? 0, lens: Number(set.lens ?? shot.lens), ratio: RATIOS.find(([n]) => n === set.ratio)?.[1] ?? shot.ratio, style: set.style ?? shot.style, backdrop: set.backdrop ?? shot.backdrop });
      const spot = (at: readonly number[] | undefined, spare: number): [number, number, number] => [at?.[0] ?? spare, 0, at?.[1] ?? 0];
      const wanted = set.people?.length ? set.people : null;
      const crowd = wanted?.length ?? (stagedFor ?? room.scene).figures.filter((f) => f.who).length + (stagedFor ? 0 : 1);
      if ((set.at ?? 1) > crowd) throw new Error(`\`at\` is ${set.at}, and the scene has ${count(crowd, "person", "people")}.`);
      if (wanted) {
        const known = new Map<string, Character>([[studio.character.name.toLowerCase(), studio.character]]);
        const next = new Scene();
        for (const [i, p] of wanted.entries()) {
          const key = (p.character ?? studio.character.name).toLowerCase();
          if (!known.has(key)) known.set(key, await findCharacter(p.character));
          const who = known.get(key)!;
          const motion = p.animation ? motionFor(who, p.animation) : who === studio.character ? studio.baked() : motionFor(who, "Idle_Loop");
          const frame = Math.min(p.frame ?? Math.round((motion.frames - 1) / 2), motion.frames - 1);
          const freeze = (m: Motion) => next.freeze(who, m, frame, next.nextName(who.name), p.color ?? null);
          const made = p.holds ? hands.lend(who, [{ prop: p.holds, side: "r", offset: NO_OFFSET }], () => freeze(closeHand(who.source.rig, motion, "r", 1))) : freeze(motion);
          // Unless they are placed, people stand beside each other.
          made.group.position.set(...spot(p.place, (i - (wanted.length - 1) / 2) * 1.2));
          made.group.rotation.set(0, (p.facing ?? 0) * RAD, 0);
          await breathe();
        }
        stagedFor = next;
      }
      const mine = stagedFor;
      if (set.pieces) {
        const into = mine ?? room.scene;
        if (mine) for (const f of mine.figures.filter((x) => x.piece)) mine.drop(f);
        for (const p of set.pieces) {
          const made = into.piece(p.piece, into.nextName(PIECES.find((x) => x.id === p.piece)!.name), p.color ?? null);
          made.group.position.set(...spot(p.place, 0));
          made.group.rotation.set(0, (p.facing ?? 0) * RAD, 0);
          made.group.scale.setScalar(p.size ?? 1);
        }
      }
      // Everything from here to the picture happens at once, so the person sees nothing of it.
      const back = view.borrow();
      let canvas: HTMLCanvasElement;
      let camera: { position: [number, number, number]; target: [number, number, number]; lens: number; roll: number };
      const pose = view.settle();
      const all = (mine ?? room.scene).figures.filter((f) => f.who);
      try {
        if (mine) { studio.character.model.visible = false; room.scene.group.visible = false; view.extras.add(mine.group); }
        view.extras.visible = true;
        const bodies = [...(mine ? [] : [bodyAt(studio.rig, pose)]), ...all.map(figureAt)];
        const one = bodies[(set.at ?? 1) - 1]!;
        const whom = ["wide", "full"].includes(shot.size) ? groupAt(bodies, mine ? 0 : bodies[0]!.yaw) : { ...one, yaw: mine ? 0 : one.yaw };
        dress(view, shot.backdrop);
        view.setLens(degreesOf(shot.lens));
        const { position, target } = frameShot(shot.level === "shoulder" ? one : whom, shot, view.frameLens(shot.ratio), shot.ratio);
        view.roll = shot.roll;
        view.lightAt(whom.place);
        view.lookFrom(position, target);
        canvas = photograph(view, shot, view.shotCamera(shot.ratio));
        camera = { position: position.toArray(), target: target.toArray(), lens: shot.lens, roll: shot.roll };
      } finally {
        mine?.group.removeFromParent();
        studio.character.model.visible = true;
        room.scene.group.visible = true;
        back();
      }
      const figures = (mine ?? room.scene).figures.map(recordFigure);
      const [actor, others] = mine ? [figures.find((f) => f.who)!, figures.filter((f) => f !== figures.find((x) => x.who))] : [recordActor(studio, pose), figures];
      const kept = await board.add(canvas, { note: set.note ?? instead?.note ?? "", camera, actor, figures: others }, instead);
      ownShots.add(kept.id);
      const number = board.numberOf(kept);
      if (asked.by) studio.say(`${asked.by}: shot ${number} is on the storyboard`);
      return { text: `Shot ${number} is on the storyboard${instead ? " in the place of the old one" : ""}. Call make_shot again without \`people\` to see the same scene from elsewhere.`, pictures: [await jpeg(smaller(canvas))] };
    },
    async make_comic({ paper = "comic", pages }, asked) {
      if (!board.shots.length) throw new Error("The storyboard is empty. Make shots with make_shot first.");
      const made = pages.map((p, n): Page => {
        const room_ = panelCount(p.layout);
        if (p.shots.length > room_) throw new Error(`Page ${n + 1} has ${room_} panels and got ${p.shots.length} shots.`);
        const page = newPage(paper, p.layout);
        const high = pageHeight(page);
        const balloons = (p.balloons ?? []).map((b): Balloon => ({ id: crypto.randomUUID(), kind: b.kind, text: b.text, x: b.at[0]!, y: b.at[1]! * high, size: b.size ?? 1, tail: b.tail ? { x: b.tail[0]!, y: b.tail[1]! * high } : null }));
        return { ...page, savedAt: n, slant: p.slant ?? 0, balloons, panels: Array.from({ length: room_ }, (_, i) => {
          const shot = p.shots[i];
          if (!shot) return EMPTY;
          const found = board.shots[shot - 1];
          if (!found) throw new Error(`There is no shot ${shot}. The storyboard has ${board.shots.length}.`);
          return { ...EMPTY, shot: found.id };
        }) };
      });
      const pictures = new Map<string, Picture>();
      await readPictures(board, pictures);
      const kept = (await store.all("pages")).length;
      for (const [n, page] of made.entries()) await store.put("pages", { ...page, savedAt: kept + n });
      studio.emit("pages");
      const shown: Blob[] = [];
      for (const page of made.slice(0, 3)) { shown.push(await jpeg(renderPage(page, 760, pictures))); await breathe(); }
      if (asked.by) studio.say(`${asked.by}: ${count(made.length, "comic page")}`);
      return { text: `${count(made.length, "page")}, also under Comic in Limber. Check that no balloon covers a face.`, pictures: shown, files: [file(await pagesPdf(made, pictures), "comic.pdf")] };
    },

    // Give out ----------------------------------------------------------------------------------
    async export(set, asked) {
      if (!set.for && !set.format) throw new Error("Say where it goes with `for`, such as unity or video, or give a `format`.");
      const target = set.for ?? "other";
      const best = setFor(studio, target);
      const format: Format = set.format ?? TARGETS[target].formats[0];
      const { last } = studio;
      const part = set.first_frame === undefined && set.last_frame === undefined ? undefined : [frameIn(set.first_frame ?? 0), frameIn(set.last_frame ?? last)] as const;
      if (part && part[0] > part[1]) throw new Error("`first_frame` is after `last_frame`.");
      if (isPicture(format)) {
        const from = set.from ?? "three_quarter";
        return giveOut(await filmFile(studio, view, format, { width: set.width ?? 1280, times: set.times ?? 1 }, { signal: asked.signal, part, media, progress: (done) => asked.progress?.(done, "Drawing"), ...(from !== "screen" && { camera: follow(studio, from) }) }));
      }
      asked.progress?.(0.3, "Writing the file");
      await breathe();
      const motions = set.animations ? set.animations.map((a) => (a.toLowerCase() === "stage" ? studio.baked() : readMotion(a))) : set.what === "my_animations" ? studio.saved.map((s) => studio.savedMotion(s)) : [studio.baked()];
      if (!motions.length) throw new Error("There is nothing in My animations yet.");
      const name = motions.length === 1 ? motions[0]!.name : set.what === "my_animations" ? "My animations" : `${studio.character.name} animations`;
      if (part && (set.animations || set.what === "my_animations")) throw new Error("`first_frame` and `last_frame` are for the animation on the stage alone.");
      const names = set.names ?? (format === "vrma" ? "vrm" : isBare(format) ? "own" : best.names);
      const made = await modelFiles(studio, name, part ? motions.map((m) => cut(m, ...part)) : motions, {
        target, format, names, mesh: !isBare(format) && (set.character ?? true), still: set.in_place ?? false, each: set.one_each ?? (set.for ? best.each : false), helper: (set.helper ?? false) && best.helper,
      }, { signal: asked.signal, progress: (done) => asked.progress?.(0.3 + done * 0.7, "Writing the file") });
      const { rig } = studio;
      const inside = motions.length > 1 ? ` In it: ${few(motions.map((m) => m.name), 30)}.` : ` ${part ? `Frames ${part[0]} to ${part[1]}` : lengthOf(motions[0]!)} at ${motions[0]!.fps} frames a second.`;
      const paths = Object.keys(made.files);
      const answer = paths.length > 1 ? giveOut({ ...made, name: `a folder with ${paths.length} files`, data: new Blob() }) : giveOut(await packed(made));
      const bones = ` ${rig.size} bones${names === "own" ? "" : `, named as in ${names}`}, ${isBare(format) || set.character === false ? "without the character" : "with the character"}.`;
      const steps = paths.length > 1 ? `\n${TARGETS[target].steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}` : "";
      return { text: `${answer.text}${inside}${bones}${steps}`, files: paths.length > 1 ? paths.map((p) => file(new Blob([made.files[p] as BlobPart]), `${made.name}/${p}`)) : answer.files! };
    },
    async save({ name }, asked) {
      const again = studio.saved.some((s) => s.motion.name === name);
      await studio.save(name);
      if (asked.by) studio.say(`${asked.by}: saved "${name}"`);
      return `Kept "${name}" in My animations.${again ? " There is another one with this name, so there are two now." : ""}`;
    },
    async save_directions({ name }) { return `Kept in My animations: ${(await saveDirections(studio, studio.baked(), name)).join(", ")}.`; },
    async take_animations({ character }) {
      const c = await findSaved(character, () => false);
      const motions = await importer.motionsOf(c);
      return `Kept ${count(motions.length, "animation")} in My animations: ${few(motions.map((m) => m.name), 60)}.`;
    },
    async show_pieces({ hide = [], show = [] }) {
      const all = studio.character.pieces ?? [];
      if (all.length < 2) return `${studio.character.name} is one piece.`;
      const find = (word: string) => (all.find((p) => p.name === word) ?? all.find((p) => alike(p.name, word))) ?? (() => { throw new Error(`There is no piece "${word}". There are: ${few(all.map((p) => p.name), 80)}.`); })();
      const [away, out] = [hide.map(find), show.map(find)];
      for (const p of away) p.mesh.removeFromParent();
      for (const p of out) p.parent.add(p.mesh);
      const saved = await store.one("characters", studio.character.id);
      if (saved && (away.length || out.length)) { await store.put("characters", { ...saved, hidden: all.filter((p) => !p.mesh.parent).map((p) => p.name) }); studio.emit("frame", "cast"); }
      return `Shown: ${few(all.filter((p) => p.mesh.parent).map((p) => p.name), 80)}.${all.some((p) => !p.mesh.parent) ? ` Put away: ${few(all.filter((p) => !p.mesh.parent).map((p) => p.name), 80)}.` : ""}`;
    },
    async rename({ kind, from, to }) {
      if (kind === "character") {
        const c = await findSaved(from, () => false);
        await store.put("characters", { ...c, path: c.path ?? c.name, name: to });
        if (studio.character.id === c.id) (studio.character as { name: string }).name = to;
        studio.emit("cast");
      } else {
        const s = studio.saved.find((x) => x.motion.name === from) ?? studio.saved.find((x) => alike(x.motion.name, from));
        if (!s) throw new Error(`There is no animation of the user's own called "${from}".`);
        await store.put("motions", { ...s, motion: { ...s.motion, name: to } });
        await studio.loadSaved();
      }
      return `"${from}" is called "${to}" now.`;
    },
    async delete({ kind, name }) {
      if (kind === "shot") {
        const shot = board.shots[Number(name) - 1];
        if (!shot) throw new Error(`There is no shot ${name}. The storyboard has ${board.shots.length}.`);
        await board.remove(shot);
      } else if (kind === "animation") {
        const s = studio.saved.find((x) => x.motion.name === name) ?? studio.saved.find((x) => alike(x.motion.name, name));
        if (!s) throw new Error(`There is no animation of the user's own called "${name}".`);
        await studio.forget(s);
      } else {
        const c = await findSaved(name, () => false);
        if (studio.character.id === c.id) throw new Error(`${shownName(c)} is on the stage. Put another character there first.`);
        await store.remove("characters", c.id);
        studio.forgetCharacter(c.id);
        studio.emit("cast");
      }
      return `Deleted the ${kind} "${name}".`;
    },
    async save_project() { return { text: "The project file holds the stage, My animations, characters, shots and comic pages.", files: [file(await projectFile(studio, media), "project.limber")] }; },
    async open_project(_, asked) {
      const [first] = asked.files ?? [];
      if (!first) throw new Error("There is no file at this path.");
      const kept = await openProject(studio, board, hands, media, await first.open());
      return `Opened it. What was in Limber already is still there. ${kept && `${kept} `}${onStage()}`;
    },
    async save_storyboard() {
      if (!board.shots.length) throw new Error("The storyboard is empty.");
      return { text: `A storyboard of ${count(board.shots.length, "shot")}.`, files: [file(await boardPdf(board), "storyboard.pdf")] };
    },
    play({ on }) { studio.setPlaying(on ?? !studio.playing); return studio.playing ? "It plays." : "It stands still."; },
    go_to_frame({ frame }) { studio.setPlaying(false); studio.seek(frameIn(frame)); return `The screen shows frame ${frame}.`; },
  };

  /** An animation on someone who is not on the stage. */
  function motionFor(who: Character, word: string): Motion {
    const { motion, rig } = findMotion(word);
    return fitMotion(motion(), rig(), who.source.rig);
  }
}

/** Measurements in words, each fault with the tool that puts it right. */
export function tellMeasured(studio: Studio, m: Measured): string {
  const { motion, body } = studio;
  const lines = [`"${motion.name}": ${m.seconds.toFixed(2)} s. ${m.travels > 0.1 ? `Travels ${said(m.travels)} m, ${said(m.speed)} m a second.` : `Stays on the spot.${m.treadmill > 0.2 ? ` Its feet fit a floor that passes by at ${said(m.treadmill)} m a second.` : ""}`} Hips ${said(m.hips.low, 0)} to ${said(m.hips.high, 0)} cm high (${said(m.hips.rest, 0)} cm standing).`];
  const foot = (s: Measured["steps"][number]) => `${s.side === "l" ? "left" : "right"} ${body.fourLegged ? (s.front ? "front paw" : "hind paw") : "foot"}`;
  if (m.down) lines.push(`It lies or sits on the floor between frames ${m.down.from} and ${m.down.to}. Feet are not counted there.`);
  if (m.steps.length) lines.push(`Steps: ${few(m.steps.map((s) => `${foot(s)} on frames ${s.from} to ${s.to} (slides ${s.slides.toFixed(1)} cm)`), 16)}.`);
  else if (!m.down) lines.push("No foot is on the floor long enough to count.");
  if (!motion.loop && m.seam < 1 && m.seconds > 0.3) lines.push("It ends as it began, and is not marked as a loop. If it is meant to repeat, mark it with add_weight and `close_loop`.");
  const faults: string[] = [];
  const slides = m.steps.filter((s) => s.slides > 3);
  if (slides.length) faults.push(`Feet slide: ${few(slides.map((s) => `${foot(s)} ${s.slides.toFixed(0)} cm on frames ${s.from} to ${s.to}`), 4)}. add_weight with \`stop_sliding\` puts it right.`);
  if (m.under) faults.push(`A foot goes ${m.under.cm.toFixed(0)} cm under the floor on frame ${m.under.frame}. Lift the hips or the foot there with pose.`);
  if (m.jolts.length) faults.push(`Sudden jumps: ${few(m.jolts.map((j) => `${j.part.replaceAll("_", " ")} by ${j.degrees.toFixed(0)}° on frame ${j.frame}`), 5)}. If that is not a strike meant to snap, add_weight with \`smooth: 0.3\` softens it.`);
  if (motion.loop && m.seam > 2) faults.push(`The loop does not close: its ends are ${m.seam.toFixed(0)} cm apart. add_weight with \`close_loop\` puts it right.`);
  lines.push(faults.length ? `Faults:\n${faults.map((f) => `- ${f}`).join("\n")}` : "No faults found: no foot slides more than 3 cm, none goes through the floor and nothing jumps.");
  return lines.join("\n");
}
