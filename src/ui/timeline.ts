import { Euler, Quaternion } from "three";
import { easeSpots, faceRow, shapeOfRow, type Spot, spotId } from "../core/between";
import { FACE } from "../core/face";
import { type Ease, EASES, type Key } from "../core/layers";
import { GROUP_NAMES, type Group, groupsOf, jointsOf } from "../core/part";
import { Pose } from "../core/pose";
import { endOf, isWhole, splitStrip, type Strip, stripOf } from "../core/strips";
import { type Contact, findContacts } from "../labs/physics";
import { chooseFiles, h } from "./dom";
import { tip } from "./keys";
import type { Media } from "./media";
import { type Entry, showMenu } from "./menu";
import { findAnimation } from "./pickers";
import { doubtsIn } from "../labs/mocap";
import type { Studio } from "./studio";

const NAMES = 132;
const RULER = 26;
const ROW = 22;
const LANE = 40;
const INK = "#1e2226";
const SOFT = "#5b666d";
const PALE = "#c3ccd0";
const BLUE = "#4f93bb";
const RED = "#d5442f";
const DEG = 180 / Math.PI;
const AXES = [["X", "#b8402e"], ["Y", "#4b7f36"], ["Z", "#2c6b9e"]] as const;

export type Sheet = "keys" | "curves" | "strips";
type Drag =
  | { what: "scrub" } | { what: "keys"; from: number; by: number; copy: boolean } | { what: "box"; x: number; y: number; toX: number; toY: number; add: boolean }
  | { what: "curve"; axis: number; frame: number; by: number; y: number } | { what: "strip"; id: string; part: "body" | "start" | "end"; x: number; by: number } | { what: "sound"; x: number; by: number } | { what: "pan"; x: number; from: number };

/** Face shapes in plain words, for the rows of the timeline. */
export const plainShape = (name: string): string => { const s = name.replace(/([A-Z])/g, " $1").toLowerCase(); return s[0]!.toUpperCase() + s.slice(1); };

/** The paper sheet under the view: frames across, and below them keys, curves or strips. */
export class Timeline {
  readonly element: HTMLElement;
  private readonly sheet = h("canvas", { class: "sheet", tabIndex: 0, "aria-label": "Timeline. Left and right arrows move one frame." });
  private readonly holder = h("div", { class: "sheet-holder" }, this.sheet);
  private readonly tools = h("div", { class: "bar-tools" });
  private feet: Contact[] = [];
  private queued = false;
  sheetNow: Sheet = "keys";
  /** Shows how the picked joint moves instead of how it turns. */
  private places = false;
  private turns: number[][] = [];
  private drag: Drag | null = null;
  private picked = new Set<string>();
  /** The strip that is picked. */
  private strip: string | null = null;
  private copied: { readonly keys: readonly { readonly channel: "rot" | "pos" | "face"; readonly at: number; readonly key: Key }[]; readonly from: number } | null = null;
  /** The first frame on the sheet and how many are on it, or null for all. */
  private zoom: { from: number; span: number } | null = null;
  private feetTimer = 0;

  constructor(private readonly studio: Studio, private readonly media: Media) {
    const play = h("button", { class: "play", title: tip("play", "Play or pause"), onclick: () => studio.setPlaying(!studio.playing) });
    const frame = h("input", { type: "number", min: "0", class: "frame", title: "Current frame", onchange: () => { studio.setPlaying(false); studio.seek(frame.valueAsNumber || 0); } });
    const of = h("span", { class: "quiet" });
    const speed = h("select", { title: "Speed", onchange: () => { studio.speed = Number(speed.value); } },
      ["0.1", "0.25", "0.5", "1", "1.5", "2"].map((v) => h("option", { value: v, selected: v === "1" }, `${v}×`)));
    const repeat = h("input", { type: "checkbox", checked: true, onchange: () => { studio.repeat = repeat.checked; } });
    const range = h("button", { class: "quiet-button", title: tip("play_all"), onclick: () => studio.setRange(null) });
    this.element = h("section", { class: "timeline", "aria-label": "Timeline" },
      h("div", { class: "bar" }, play, frame, of, speed, h("label", { class: "check" }, repeat, "Repeat"), range, h("span", { class: "gap" }), this.tools, this.sheets), this.holder);
    this.showSheets();

    const refresh = () => {
      play.textContent = studio.playing ? "Pause" : "Play";
      if (document.activeElement !== frame) frame.value = String(Math.round(studio.frame));
      of.textContent = `of ${studio.last}, ${(studio.last / studio.shown.fps).toFixed(2)} s`;
      range.hidden = !studio.range;
      if (studio.range) range.textContent = `Only ${studio.range[0]} to ${studio.range[1]}`;
      this.showTools();
      this.keepInSight();
      this.redraw();
    };
    studio.on(["frame", "play", "history", "range", "settings"], refresh);
    studio.on(["selection", "motion"], () => { this.readTurns(); refresh(); });
    studio.on("motion", () => {
      const there = new Set(studio.spots.map(spotId));
      this.picked = new Set([...this.picked].filter((id) => there.has(id)));
      if (this.strip && !studio.now.strips.some((s) => s.id === this.strip)) this.strip = null;
      this.readFeet();
    });
    // Copied keys belong to the joints of the skeleton they came from.
    studio.on("character", () => { this.zoom = null; this.copied = null; this.picked.clear(); });
    studio.on("media", () => { this.showTools(); this.redraw(); });
    this.readFeet(0);
    new ResizeObserver(() => this.redraw()).observe(this.holder);
    this.listen();
    refresh();
  }
  private readonly sheets = h("div", { class: "tabs sheets", role: "tablist", "aria-label": "What the timeline shows" });
  private showSheets(): void {
    this.sheets.replaceChildren(...([["keys", "Keys", "time_keys"], ["curves", "Curves", "time_curves"], ["strips", "Strips", "time_strips"]] as const).map(([id, name, key]) =>
      h("button", { role: "tab", class: id === "keys" ? "" : "expert", "aria-selected": String(this.sheetNow === id), title: tip(key), onclick: () => this.open(id) }, name)));
  }
  open(sheet: Sheet): void {
    this.sheetNow = sheet;
    this.showSheets();
    this.showTools();
    this.readTurns();
    this.holder.scrollTop = 0;
    this.redraw();
  }

  /** The buttons that go with what the sheet shows. They stay the same elements while their kind stays, so that focus is not lost. */
  private shownTools = "";
  private refreshTools: () => void = () => {};
  private showTools(): void {
    const { studio } = this;
    const strip = this.sheetNow === "strips" ? studio.now.strips.find((s) => s.id === this.strip) : undefined;
    const kind = this.sheetNow === "strips" ? `strips ${strip ? `${strip.id} ${strip.joints ? "upper" : "main"}` : ""}` : this.sheetNow;
    if (kind === this.shownTools) { this.refreshTools(); return; }
    this.shownTools = kind;
    if (this.sheetNow === "strips") { this.showStripTools(strip); return; }
    const key = h("button", { title: tip("key_joint", "Key the picked joints on this frame"), onclick: () => this.keySelected() }, "Key joint");
    const drop = h("button", { title: tip("delete_key", "Delete the picked keys, or the picked joints' keys on this frame"), onclick: () => this.dropKeys() }, "Delete key");
    const ease = h("select", { title: "How it goes on from here to the next key", onchange: () => { const spots = this.chosen(); studio.changeLayer("Change how a key goes on", (l) => easeSpots(l, spots, ease.value as Ease)); } }, EASES.map(([v, name]) => h("option", { value: v }, name)));
    const places = h("button", { "aria-pressed": String(this.places), title: "Shows how the joint moves instead of how it turns", onclick: () => { this.places = !this.places; places.setAttribute("aria-pressed", String(this.places)); this.readTurns(); this.redraw(); } }, "Moves");
    this.refreshTools = () => {
      const spots = this.chosen();
      key.disabled = studio.selected < 0 || studio.playing || Boolean(studio.preview);
      drop.disabled = studio.playing || Boolean(studio.preview) || !spots.length;
      ease.hidden = drop.disabled;
      if (!ease.hidden) ease.value = this.easeOf(spots[0]!);
    };
    this.refreshTools();
    this.tools.replaceChildren(ease, ...(this.sheetNow === "curves" ? [places] : []), key, drop);
  }
  private showStripTools(strip: Strip | undefined): void {
    const { studio } = this;
    this.refreshTools = () => {};
    const change = (label: string, to: Partial<Strip>) => void studio.attempt(() => studio.setStrips(label, studio.now.strips.map((s) => (s.id === this.strip ? { ...s, ...to } : s))));
    const add = h("button", { title: "Puts another animation after the last one", onclick: () => void this.addStrip() }, "Add animation");
    if (!strip) { this.tools.replaceChildren(h("span", { class: "quiet" }, "Click a strip to change it"), add); return; }
    const speed = h("input", { type: "number", min: "10", max: "1000", step: "5", value: String(Math.round(strip.speed * 100)), title: "Its speed in percent", onchange: () => change("Speed of a strip", { speed: Math.min(10, Math.max(0.1, (speed.valueAsNumber || 100) / 100)) }) });
    const times = h("input", { type: "number", min: "1", max: "100", value: String(strip.times), title: "How often it plays", onchange: () => change("Repeat a strip", { times: Math.min(100, Math.max(1, Math.round(times.valueAsNumber || 1))) }) });
    const groups = groupsOf(studio.body);
    const part = groups.find((g) => { const all = jointsOf(studio.body, g); return strip.joints?.length === all.size && strip.joints.every((j) => all.has(j)); });
    const parts = h("select", { title: "What it changes. A part of the body goes on the upper row", onchange: () => change("Part of a strip", { joints: parts.value ? [...jointsOf(studio.body, parts.value as Group)] : null }) },
      h("option", { value: "", selected: !strip.joints }, "Whole body"), ...(strip.joints && !part ? [h("option", { value: "own", selected: true, disabled: true }, `${strip.joints.length} joints`)] : []), ...groups.map((g) => h("option", { value: g, selected: g === part }, GROUP_NAMES[g])));
    this.tools.replaceChildren(h("label", { class: "check" }, speed, "%"), h("label", { class: "check" }, times, "times"), parts,
      h("button", { title: tip("cut_strip"), onclick: () => this.cutStrip() }, "Cut"), h("button", { title: "Takes it off the timeline", onclick: () => this.dropKeys() }, "Remove"), add);
  }

  // Keys ------------------------------------------------------------------------------------------
  /** The keys a command works on: the picked ones, or those of the picked joints on this frame. */
  private chosen(): Spot[] {
    const { studio } = this;
    const { spots } = studio;
    if (this.picked.size) return spots.filter((s) => this.picked.has(spotId(s)));
    const now = Math.round(studio.frame);
    return spots.filter((s) => s.frame === now && studio.picked.has(s.bone));
  }
  private easeOf({ bone, frame }: Spot): Ease {
    const layer = this.studio.layers[this.studio.layer]!;
    const shape = shapeOfRow(bone);
    return (shape === null ? layer.rot.get(bone) ?? layer.pos.get(bone) : layer.face.get(shape))?.find((k) => k.frame === frame)?.ease ?? "smooth";
  }
  keySelected(all = false): void {
    const { studio } = this;
    if ((studio.selected < 0 && !all) || studio.preview) return;
    void studio.attempt(() => studio.keyPose(all ? "Key the pose" : studio.picked.size > 1 ? "Key joints" : "Key joint", studio.poseAt(Math.round(studio.frame), new Pose(studio.rig)), new Set(all ? studio.mask?.joints ?? studio.rig.bones.keys() : studio.picked)));
  }
  dropKeys(): void {
    const { studio } = this;
    if (studio.preview) return;
    if (this.sheetNow === "strips" && this.strip) {
      void studio.attempt(() => { const { strips } = studio.now; studio.setStrips("Take a strip away", strips.filter((s) => s.id !== this.strip)); });
      return;
    }
    const spots = this.chosen();
    if (spots.length) studio.dropKeys(spots);
  }
  /** Picks every key there is. Says no when the timeline is not in use. */
  pickAll(): boolean {
    if (this.sheetNow === "strips" || document.activeElement !== this.sheet) return false;
    this.picked = new Set(this.studio.spots.map(spotId));
    this.showTools();
    this.redraw();
    return true;
  }
  letGo(): boolean {
    if (!this.picked.size && !this.strip) return false;
    this.picked.clear();
    this.strip = null;
    this.showTools();
    this.redraw();
    return true;
  }
  copyKeys(): boolean {
    if (!this.picked.size) { this.copied = null; return false; }
    const layer = this.studio.layers[this.studio.layer]!;
    const keys = (["rot", "pos", "face"] as const).flatMap((channel) => [...layer[channel]].flatMap(([at, all]) => all.filter((k) => this.picked.has(`${channel === "face" ? faceRow(at) : at}:${k.frame}`)).map((key) => ({ channel, at, key }))));
    this.copied = { keys, from: Math.min(...keys.map((k) => k.key.frame)) };
    this.studio.say(`Copied ${keys.length === 1 ? "1 key" : `${this.picked.size} keys`}. Paste puts them where the red line is.`);
    return true;
  }
  pasteKeys(): boolean {
    const { studio, copied } = this;
    if (!copied) return false;
    const by = Math.round(studio.frame) - copied.from;
    const fits = copied.keys.filter(({ key }) => key.frame + by <= studio.last);
    if (!fits.length) return true;
    studio.changeLayer("Paste keys", (layer) => fits.reduce((l, { channel, at, key }) => {
      const frame = key.frame + by;
      return { ...l, [channel]: new Map(l[channel]).set(at, [...(l[channel].get(at) ?? []).filter((k) => k.frame !== frame), { ...key, frame }].sort((a, b) => a.frame - b.frame)) };
    }, layer));
    this.picked = new Set(fits.map(({ channel, at, key }) => `${channel === "face" ? faceRow(at) : at}:${key.frame + by}`));
    this.redraw();
    return true;
  }
  /** Goes to the next key or the one before: of the picked joints, or of any when none is picked. */
  goToKey(way: 1 | -1): void {
    const { studio } = this;
    const now = Math.round(studio.frame);
    const frames = studio.spots.filter((s) => !studio.picked.size || studio.picked.has(s.bone)).map((s) => s.frame);
    const next = frames.filter((f) => (way > 0 ? f > now : f < now)).reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a), Infinity);
    if (next === Infinity) return;
    studio.setPlaying(false);
    studio.seek(next);
  }

  // Strips ----------------------------------------------------------------------------------------
  async addStrip(): Promise<void> {
    const { studio } = this;
    const found = await findAnimation(studio, "Which animation comes next?");
    if (found) await studio.attempt(() => this.putStrip(found()));
  }
  /** Puts an animation after the last one, or on a frame. With a mask it goes on the upper row. */
  putStrip(motion: Strip["motion"], at?: number): void {
    const { studio } = this;
    const { strips } = studio.now;
    const { fps } = studio.motion;
    const joints = studio.mask ? [...studio.mask.joints] : null;
    const end = Math.max(0, ...strips.filter((s) => !s.joints).map((s) => endOf(s, fps)));
    // They lie over each other a little, so that one goes over into the next.
    const overlap = Math.min(6, motion.frames - 1);
    const strip = stripOf(motion, at ?? (joints ? Math.round(studio.frame) : Math.max(0, end - overlap)), { joints });
    studio.setStrips(`Add ${motion.name}`, [...strips, strip]);
    this.strip = strip.id;
    if (this.sheetNow !== "strips") this.open("strips"); else { this.shownTools = ""; this.showTools(); }
    this.zoom = null;
  }
  cutStrip(): void {
    const { studio } = this;
    const { strips } = studio.now;
    const frame = Math.round(studio.frame);
    const { fps } = studio.motion;
    const s = strips.find((x) => x.id === this.strip) ?? strips.find((x) => !x.joints && x.at < frame && endOf(x, fps) > frame);
    const two = s && splitStrip(s, frame, fps);
    if (!two) { studio.say(s && s.times > 1 ? "A strip that repeats cannot be cut. Let it play once, or add it twice." : "Put the red line inside a strip first.", true); return; }
    void studio.attempt(() => { studio.setStrips("Cut a strip", strips.flatMap((x) => (x === s ? two : [x]))); this.strip = two[1].id; this.shownTools = ""; this.showTools(); });
  }
  /** Which row each strip lies on: 0 for the main one. Two on the upper rows never lie over each other. */
  private lanes(): Map<string, number> {
    const { strips, motion: { fps } } = this.studio.now;
    const out = new Map<string, number>();
    const ends: number[] = [];
    for (const s of [...strips].sort((a, b) => a.at - b.at)) {
      if (!s.joints) { out.set(s.id, 0); continue; }
      let lane = ends.findIndex((e) => e < s.at);
      if (lane < 0) lane = ends.length;
      ends[lane] = endOf(s, fps);
      out.set(s.id, lane + 1);
    }
    return out;
  }
  /** A strip as it is while it is dragged. */
  private moved(s: Strip): Strip {
    const { drag } = this;
    if (drag?.what !== "strip" || drag.id !== s.id || !drag.by) return s;
    const { fps } = this.studio.motion;
    if (drag.part === "body") return { ...s, at: Math.max(0, s.at + this.snapTo(s, drag.by)) };
    const own = Math.round(drag.by * s.speed * (s.motion.fps / fps));
    if (drag.part === "start") {
      const from = Math.min(s.to - 1, Math.max(0, s.from + own));
      return { ...s, from, at: Math.max(0, s.at + Math.round(((from - s.from) / s.speed) * (fps / s.motion.fps))) };
    }
    return { ...s, to: Math.max(s.from + 1, Math.min(s.motion.frames - 1, s.to + own)) };
  }
  /** Lets a strip stop at the ends of the others and at the red line. */
  private snapTo(s: Strip, by: number): number {
    const { fps } = this.studio.motion;
    const near = 7 / Math.max(this.x(1) - this.x(0), 0.01);
    const goals = [0, Math.round(this.studio.frame), ...this.studio.now.strips.filter((o) => o.id !== s.id).flatMap((o) => [o.at, endOf(o, fps)])];
    const best = [s.at, endOf(s, fps)].flatMap((e) => goals.map((g) => g - e)).reduce((a, b) => (Math.abs(b - by) < Math.abs(a - by) ? b : a), Infinity);
    return Math.abs(best - by) <= near ? best : by;
  }

  // What is on the sheet ----------------------------------------------------------------------------
  private readFeet(wait = 160): void {
    clearTimeout(this.feetTimer);
    const read = () => { this.feet = findContacts(this.studio.rig, this.studio.baked(), true); this.redraw(); };
    if (wait) this.feetTimer = window.setTimeout(read, wait); else read();
  }
  /** The picked joint's turn from rest on every frame in degrees, without jumps past 180, or its place in centimetres. */
  private readTurns(): void {
    const { studio } = this;
    this.turns = [];
    if (this.sheetNow !== "curves" || studio.selected < 0) return;
    const pose = new Pose(studio.rig);
    const { restRot, restPos } = studio.rig.bones[studio.selected]!;
    const rest = new Quaternion().fromArray(restRot).invert();
    for (let f = 0; f <= studio.last; f++) {
      studio.poseAt(f, pose);
      if (this.places) { this.turns.push([0, 1, 2].map((k) => (pose.pos[studio.selected * 3 + k]! - restPos[k]!) * 100)); continue; }
      const e = new Euler().setFromQuaternion(rest.clone().multiply(new Quaternion().fromArray(pose.rot, studio.selected * 4)));
      const before = this.turns[f - 1];
      this.turns.push([e.x, e.y, e.z].map((v, k) => { let d = v * DEG; while (before && d - before[k]! > 180) d -= 360; while (before && d - before[k]! < -180) d += 360; return d; }));
    }
  }
  /** Turns degrees into a height on the sheet. */
  private scale(): (degrees: number) => number {
    let [low, high] = [-5, 5];
    const [a, b] = this.sight;
    for (let f = Math.max(0, Math.floor(a)); f <= Math.min(this.turns.length - 1, b); f++) for (const v of this.turns[f]!) { low = Math.min(low, v); high = Math.max(high, v); }
    const room = Math.max(60, this.holder.clientHeight - RULER - 26);
    return (d) => RULER + 13 + ((high - d) / (high - low)) * room;
  }
  private get steps(): readonly (readonly [Contact["side"], boolean, string])[] {
    return this.studio.body.fourLegged
      ? [["l", false, "Left hind down"], ["r", false, "Right hind down"], ["l", true, "Left front down"], ["r", true, "Right front down"]]
      : [["l", false, "Left foot down"], ["r", false, "Right foot down"]];
  }
  /** The rows of keys: all together first, then each joint that has some. */
  private rows(): (number | "all")[] {
    const { studio } = this;
    if (studio.preview) return [];
    const { rot, pos, face } = studio.layers[studio.layer]!;
    const joints = [...new Set([...rot.keys(), ...pos.keys()])].sort((a, b) => a - b);
    const shapes = [...face.keys()].sort((a, b) => a - b).map(faceRow);
    return joints.length + shapes.length ? ["all", ...joints, ...shapes] : [];
  }
  private rowName(row: number | "all"): string {
    if (row === "all") return "All keys";
    const shape = shapeOfRow(row);
    return shape === null ? this.studio.body.nameOf(row) : plainShape(FACE[shape]!);
  }
  private spotsIn(row: number | "all"): Spot[] { return this.studio.spots.filter((s) => row === "all" || s.bone === row); }
  /** Rows above the keys: the feet, and the sound when there is one. */
  private get head(): number { return RULER + ROW * this.steps.length + (this.media.sound ? ROW + 12 : 0); }
  private rowAt(y: number): number | "all" | undefined { return y < this.head ? undefined : this.rows()[Math.floor((y - this.head) / ROW)]; }

  // Where things are --------------------------------------------------------------------------------
  /** How far the sheet reaches. Strips can be dragged past the end. */
  private get end(): number { const { last } = this.studio; return this.sheetNow === "strips" ? Math.max(last + 10, Math.round(last * 1.15)) : Math.max(last, 1); }
  /** The first and last frame that can be seen. */
  private get sight(): readonly [number, number] { return this.zoom ? [this.zoom.from, this.zoom.from + this.zoom.span] : [0, this.end]; }
  private get wide(): number { return this.holder.clientWidth - NAMES - 24; }
  private x(frame: number): number { const [a, b] = this.sight; return NAMES + 12 + ((frame - a) / (b - a)) * this.wide; }
  private frameAt(x: number): number { const [a, b] = this.sight; return a + ((x - NAMES - 12) / this.wide) * (b - a); }
  zoomBy(by: number, about = this.studio.frame): void {
    const [a, b] = this.sight;
    const span = Math.min(this.end, Math.max(6, (b - a) * by));
    if (span >= this.end) { this.fit(); return; }
    const part = (about - a) / (b - a);
    this.zoom = { from: Math.min(this.end - span, Math.max(0, about - part * span)), span };
    this.redraw();
  }
  fit(): void { this.zoom = null; this.redraw(); }
  /** Turns the page when the red line leaves it. */
  private keepInSight(): void {
    const { zoom, studio } = this;
    if (!zoom || this.drag) return;
    if (zoom.span > this.end) { this.zoom = null; return; }
    if (studio.frame < zoom.from || studio.frame > zoom.from + zoom.span) zoom.from = Math.min(Math.max(0, this.end - zoom.span), Math.max(0, studio.frame - zoom.span * (studio.playing ? 0.05 : 0.5)));
  }

  // The mouse ---------------------------------------------------------------------------------------
  /** What is under the pointer: something to drag, or null. */
  private grab(x: number, y: number): Drag | null {
    const { studio } = this;
    if (studio.preview || y < RULER) return null;
    if (this.media.sound && y > this.head - ROW - 12 && y < this.head && this.sheetNow !== "curves") return { what: "sound", x, by: 0 };
    if (this.sheetNow === "curves") {
      if (studio.selected < 0) return null;
      const at = this.scale();
      for (const { frame } of this.spotsIn(studio.selected)) for (const axis of [0, 1, 2]) if (Math.hypot(this.x(frame) - x, at(this.turns[frame]?.[axis] ?? 1e9) - y) < 8) return { what: "curve", axis, frame, by: 0, y };
      return null;
    }
    if (this.sheetNow === "strips") {
      const lanes = this.lanes();
      const { fps } = studio.motion;
      const lane = this.laneAt(y);
      // The later strip lies on top where two meet.
      for (const s of [...studio.now.strips].sort((a, b) => b.at - a.at)) {
        if (lanes.get(s.id) !== lane) continue;
        const [a, b] = [this.x(s.at), this.x(endOf(s, fps))];
        if (x < a - 4 || x > b + 4) continue;
        return { what: "strip", id: s.id, part: b - a > 24 && x < a + 7 ? "start" : b - a > 24 && x > b - 7 ? "end" : "body", x, by: 0 };
      }
      return null;
    }
    const row = this.rowAt(y);
    const spot = row === undefined ? undefined : this.spotsIn(row).filter((s) => Math.abs(this.x(s.frame) - x) < 8).sort((a, b) => Math.abs(this.x(a.frame) - x) - Math.abs(this.x(b.frame) - x))[0];
    return spot ? { what: "keys", from: spot.frame, by: 0, copy: false } : null;
  }
  private get upper(): number { return Math.max(0, ...this.lanes().values()); }
  private laneTop(lane: number): number { return this.head + 6 + (this.upper - lane) * (LANE + 4); }
  private laneAt(y: number): number { return this.upper - Math.floor((y - this.head - 6) / (LANE + 4)); }

  private listen(): void {
    const { sheet, studio } = this;
    const go = (x: number) => studio.seek(Math.min(studio.last, Math.max(0, Math.round(this.frameAt(x)))));
    sheet.addEventListener("pointerdown", (e) => {
      const { offsetX: x, offsetY: y } = e;
      if (e.button === 1) { e.preventDefault(); sheet.setPointerCapture(e.pointerId); this.drag = { what: "pan", x, from: this.sight[0] }; return; }
      if (e.button !== 0) return;
      if (x < NAMES) {
        // A joint's name picks the joint with its keys.
        const row = this.sheetNow === "keys" ? this.rowAt(y) : undefined;
        if (row === undefined) return;
        if (row !== "all" && row >= 0) studio.select(row, e.shiftKey || e.ctrlKey ? "toggle" : "only");
        const ids = this.spotsIn(row).map(spotId);
        this.picked = new Set(e.shiftKey || e.ctrlKey ? [...this.picked, ...ids] : ids);
        this.showTools();
        this.redraw();
        return;
      }
      sheet.setPointerCapture(e.pointerId);
      studio.setPlaying(false);
      this.drag = this.grab(x, y);
      const { drag } = this;
      if (!drag) {
        if (this.sheetNow === "strips") { this.strip = null; this.showTools(); }
        // On the rows of keys a drag picks with a box. Everywhere else it moves the red line.
        if (this.sheetNow === "keys" && y >= this.head && this.rows().length) this.drag = { what: "box", x, y, toX: x, toY: y, add: e.shiftKey };
        else { this.drag = { what: "scrub" }; go(x); }
        return;
      }
      if (drag.what === "keys") {
        const row = this.rowAt(y)!;
        const ids = this.spotsIn(row).filter((s) => s.frame === drag.from).map(spotId);
        if (e.shiftKey || e.ctrlKey) { for (const id of ids) if (this.picked.has(id) && ids.length === 1) this.picked.delete(id); else this.picked.add(id); }
        else if (!ids.every((id) => this.picked.has(id))) this.picked = new Set(ids);
        if (row !== "all" && row >= 0) studio.select(row, e.shiftKey || e.ctrlKey ? "add" : "only");
        drag.copy = e.altKey;
        studio.seek(drag.from);
        this.showTools();
      } else if (drag.what === "curve") studio.seek(drag.frame);
      else if (drag.what === "strip") { this.strip = drag.id; this.showTools(); this.redraw(); }
    });
    const moved = (e: PointerEvent) => {
      const { offsetX: x, offsetY: y } = e;
      if (!sheet.hasPointerCapture(e.pointerId)) {
        const over = this.grab(x, y);
        sheet.style.cursor = !over ? (x < NAMES ? "pointer" : "") : over.what === "strip" && over.part !== "body" ? "ew-resize" : "grab";
        return;
      }
      const { drag } = this;
      if (!drag) return;
      const frames = (from: number) => Math.round(this.frameAt(x) - this.frameAt(from));
      switch (drag.what) {
        case "scrub": go(x); return;
        case "keys": {
          // Keys that are moved together stop together, or those at the end would fall into one.
          const all = this.chosen().map((s) => s.frame);
          drag.by = Math.min(studio.last - Math.max(drag.from, ...all), Math.max(-Math.min(drag.from, ...all), Math.round(this.frameAt(x)) - drag.from));
          break;
        }
        case "box": drag.toX = x; drag.toY = y; break;
        case "curve": { const at = this.scale(); drag.by = (drag.y - y) / (at(0) - at(1)); break; }
        case "strip": case "sound": drag.by = frames(drag.x); break;
        case "pan": if (this.zoom) this.zoom.from = Math.min(this.end - this.zoom.span, Math.max(0, drag.from - ((x - drag.x) / this.wide) * this.zoom.span));
      }
      this.redraw();
    };
    sheet.addEventListener("pointermove", moved);
    // Where it is let go counts, also after a quick pull.
    sheet.addEventListener("pointerup", (e) => { moved(e); const { drag } = this; this.drag = null; if (drag) this.drop(drag); this.redraw(); });
    sheet.addEventListener("pointercancel", () => { this.drag = null; this.redraw(); });
    sheet.addEventListener("wheel", (e) => {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoomBy(Math.exp(e.deltaY * 0.0022), this.frameAt(e.offsetX)); return; }
      const across = e.shiftKey ? e.deltaY : e.deltaX;
      if (!this.zoom || !across) return;
      e.preventDefault();
      this.zoom.from = Math.min(this.end - this.zoom.span, Math.max(0, this.zoom.from + (across / this.wide) * this.zoom.span));
      this.redraw();
    }, { passive: false });
    sheet.addEventListener("contextmenu", (e) => { e.preventDefault(); this.menu(e); });
    // An animation dragged here from the library becomes a strip.
    this.holder.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("text/limber-animation")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    this.holder.addEventListener("drop", (e) => {
      const id = e.dataTransfer?.getData("text/limber-animation");
      if (!id) return;
      e.preventDefault();
      const at = this.sheetNow === "strips" ? Math.max(0, Math.round(this.frameAt(e.offsetX))) : undefined;
      void studio.attempt(() => { const own = studio.saved.find((s) => s.id === id); this.putStrip(own ? studio.savedMotion(own) : studio.libraryMotion(id), at); });
    });
  }
  private drop(drag: Drag): void {
    const { studio } = this;
    if (drag.what === "keys" && drag.by) {
      const spots = this.chosen();
      this.picked = new Set(spots.map((s) => spotId({ ...s, frame: Math.min(studio.last, Math.max(0, s.frame + drag.by)) })));
      studio.moveKeys(spots, (f) => f + drag.by, drag.copy);
      studio.seek(drag.from + drag.by);
    }
    if (drag.what === "box") {
      if (Math.hypot(drag.toX - drag.x, drag.toY - drag.y) < 5) { this.picked.clear(); this.showTools(); studio.seek(Math.round(this.frameAt(drag.x))); return; }
      const [left, right, top, low] = [Math.min(drag.x, drag.toX), Math.max(drag.x, drag.toX), Math.min(drag.y, drag.toY), Math.max(drag.y, drag.toY)];
      const inside = this.rows().flatMap((row, n) => { const y = this.head + (n + 0.5) * ROW; return y < top || y > low ? [] : this.spotsIn(row).filter((s) => this.x(s.frame) >= left && this.x(s.frame) <= right).map(spotId); });
      this.picked = new Set(drag.add ? [...this.picked, ...inside] : inside);
      this.showTools();
    }
    if (drag.what === "curve" && Math.abs(drag.by) > 0.05) {
      const bone = studio.selected;
      const pose = studio.poseAt(drag.frame, new Pose(studio.rig));
      const value = this.turns[drag.frame]!.map((v, k) => v + (k === drag.axis ? drag.by : 0)) as [number, number, number];
      const { restRot, restPos } = studio.rig.bones[bone]!;
      if (this.places) value.forEach((v, k) => { pose.pos[bone * 3 + k] = restPos[k]! + v / 100; });
      else new Quaternion().fromArray(restRot).multiply(new Quaternion().setFromEuler(new Euler(...(value.map((v) => v / DEG) as [number, number, number])))).toArray(pose.rot, bone * 4);
      void studio.attempt(() => studio.keyPose("Bend a curve", pose, new Set([bone])));
    }
    if (drag.what === "strip" && drag.by) {
      this.drag = drag;
      const strips = studio.now.strips.map((s) => this.moved(s));
      this.drag = null;
      void studio.attempt(() => studio.setStrips(drag.part === "body" ? "Move a strip" : "Trim a strip", strips));
      this.shownTools = "";
      this.showTools();
    }
    if (drag.what === "sound" && drag.by) void this.media.changeSound({ at: this.media.sound!.at + drag.by });
  }

  private menu(e: MouseEvent): void {
    const { studio, media } = this;
    const { offsetX: x, offsetY: y } = e;
    const over = this.grab(x, y);
    if (over?.what === "keys" && !this.picked.size) { this.picked = new Set(this.spotsIn(this.rowAt(y)!).filter((s) => s.frame === over.from).map(spotId)); this.redraw(); }
    if (over?.what === "strip") { this.strip = over.id; this.showTools(); this.redraw(); }
    const spots = this.sheetNow === "strips" ? [] : this.chosen();
    const [first, last] = [Math.min(...spots.map((s) => s.frame)), Math.max(...spots.map((s) => s.frame))];
    const shape = (label: string, to: (f: number) => number) => () => { const moved = spots.map((s) => spotId({ ...s, frame: Math.min(studio.last, Math.max(0, Math.round(to(s.frame)))) })); studio.moveKeys(spots, to); this.picked = new Set(moved); void label; };
    const strip = this.sheetNow === "strips" && this.strip;
    const list: Entry[] = [
      ...(spots.length ? [
        ...EASES.map(([ease, name]): Entry => ({ name, on: this.easeOf(spots[0]!) === ease, run: () => studio.changeLayer("Change how a key goes on", (l) => easeSpots(l, spots, ease)) })), "line" as const,
        { name: "Copy keys", key: "copy_pose" as const, run: () => this.copyKeys() },
        last > first && { name: "Twice as long", run: shape("Stretch keys", (f) => first + (f - first) * 2) }, last > first && { name: "Half as long", run: shape("Squeeze keys", (f) => first + (f - first) / 2) },
        last > first && { name: "Turn round in time", run: shape("Turn keys round", (f) => first + last - f) },
        { name: spots.length > 1 ? "Delete keys" : "Delete key", key: "delete_key" as const, run: () => this.dropKeys() }] : []),
      this.copied && this.sheetNow !== "strips" && { name: "Paste keys here", key: "paste_pose" as const, run: () => { studio.seek(Math.round(this.frameAt(x))); this.pasteKeys(); } },
      strip && { name: "Cut at the red line", key: "cut_strip" as const, run: () => this.cutStrip() },
      strip && { name: "Copy it to the end", run: () => { const s = studio.now.strips.find((o) => o.id === strip)!; void studio.attempt(() => studio.setStrips("Copy a strip", [...studio.now.strips, { ...s, id: crypto.randomUUID(), at: Math.max(...studio.now.strips.filter((o) => Boolean(o.joints) === Boolean(s.joints)).map((o) => endOf(o, studio.motion.fps))) }])); } },
      strip && { name: "Remove", key: "delete_key" as const, run: () => this.dropKeys() },
      "line",
      { name: "Play from here", key: "play_from", run: () => studio.setRange([Math.round(this.frameAt(x)), studio.range?.[1] ?? studio.last]) }, { name: "Play up to here", key: "play_to", run: () => studio.setRange([studio.range?.[0] ?? 0, Math.round(this.frameAt(x))]) },
      studio.range && { name: "Play everything again", key: "play_all", run: () => studio.setRange(null) }, "line",
      { name: media.sound ? "Another sound" : "Add a sound", run: () => void this.askSound() },
      media.sound && { name: media.muted ? "Sound on" : "Sound off", key: "mute", run: () => media.mute() }, media.sound && { name: "Take the sound away", run: () => void media.setSound(null) },
      { name: "Show all frames", key: "time_fit", run: () => this.fit() },
    ];
    showMenu(e, list);
  }
  async askSound(): Promise<void> {
    const [file] = await chooseFiles("audio/*,.mp3,.wav,.ogg,.m4a,.flac,video/mp4,video/webm", false);
    if (file) await this.studio.attempt(async () => { await this.media.setSound({ name: file.name, file, at: 0 }); this.studio.say(`"${file.name}" plays along now. Drag it on the timeline to move it.`); });
  }

  // Drawing -----------------------------------------------------------------------------------------
  private redraw(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.draw(); });
  }
  private draw(): void {
    const { studio, holder, sheet, media } = this;
    const { steps } = this;
    const curves = this.sheetNow === "curves";
    const strips = this.sheetNow === "strips";
    const keyed = this.sheetNow === "keys" ? this.rows() : [];
    const wide = holder.clientWidth;
    const need = strips ? this.head + (this.upper + 1) * (LANE + 4) + 30 : this.head + ROW * Math.max(keyed.length, 1) + 6;
    const tall = curves ? holder.clientHeight : Math.max(holder.clientHeight, need);
    const ratio = Math.min(devicePixelRatio, 2);
    if (sheet.width !== Math.round(wide * ratio) || sheet.height !== Math.round(tall * ratio)) {
      sheet.width = Math.round(wide * ratio);
      sheet.height = Math.round(tall * ratio);
      sheet.style.height = `${tall}px`;
    }
    const ink = sheet.getContext("2d")!;
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    ink.fillStyle = "#e9ecea";
    ink.fillRect(0, 0, wide, tall);
    ink.textBaseline = "middle";

    // Where a video could not be read well.
    for (const d of doubtsIn.get(studio.preview ?? studio.motion) ?? []) {
      const [a, b] = [Math.max(NAMES, this.x(d.from - 0.5)), this.x(d.to + 0.5)];
      ink.fillStyle = "rgba(200, 64, 46, 0.09)";
      ink.fillRect(a, RULER, b - a, tall - RULER);
      ink.fillStyle = "rgba(200, 64, 46, 0.75)";
      ink.fillRect(a, RULER - 4, b - a, 4);
    }
    const [from, to] = this.sight;
    const { last } = studio;
    const gap = this.x(1) - this.x(0);
    const every = [1, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((n) => n * gap >= 34) ?? 5000;
    const step = gap < 5 ? every : 1;
    for (let f = Math.ceil(Math.max(0, from) / step) * step; f <= Math.min(to, strips ? this.end : last); f += step) {
      const named = f % every === 0;
      const x = Math.round(this.x(f)) + 0.5;
      ink.strokeStyle = named ? "#9fb9c6" : "#d3dadc";
      ink.lineWidth = 1;
      ink.beginPath();
      ink.moveTo(x, RULER - (named ? 7 : 3));
      ink.lineTo(x, tall);
      ink.stroke();
      if (!named) continue;
      ink.font = "500 12px Barlow";
      ink.fillStyle = f > last ? "#a5afb4" : INK;
      ink.textAlign = "center";
      ink.fillText(String(f), x, 10);
    }
    ink.textAlign = "left";
    if (studio.range) {
      ink.fillStyle = "rgba(91, 102, 109, 0.22)";
      const [a, b] = studio.range;
      if (this.x(a) > NAMES + 12) ink.fillRect(NAMES + 12, 0, this.x(a) - NAMES - 12, tall);
      if (this.x(b) < wide) ink.fillRect(this.x(b), 0, wide - this.x(b), tall);
    }
    const line = (y: number) => { ink.strokeStyle = PALE; ink.lineWidth = 1; ink.beginPath(); ink.moveTo(0, y + 0.5); ink.lineTo(wide, y + 0.5); ink.stroke(); };
    const names: [string, number, boolean][] = [];
    const row = (y: number, name: string, strong = false, high = ROW) => { line(y); names.push([name, y + high / 2 + 1, strong]); return y + high / 2; };
    ink.save();
    ink.beginPath();
    ink.rect(NAMES, 0, wide - NAMES, tall);
    ink.clip();
    if (!curves) {
      steps.forEach(([side, front, name], n) => {
        const y = row(RULER + n * ROW, name);
        ink.fillStyle = BLUE;
        for (const c of this.feet) if (c.side === side && c.front === front && c.to >= from && c.from <= to) ink.fillRect(this.x(c.from), y - 3, Math.max(this.x(c.to) - this.x(c.from), 3), 6);
      });
      if (media.sound) this.drawSound(ink, row(RULER + steps.length * ROW, media.muted ? "Sound, off" : "Sound", false, ROW + 12));
    }
    if (curves) this.drawCurves(ink, wide, names);
    if (strips) this.drawStrips(ink, names, line);
    if (!keyed.length && this.sheetNow === "keys") {
      row(this.head, "Keys");
      ink.fillStyle = SOFT;
      ink.font = "13px Barlow";
      ink.fillText(studio.preview ? "Keep or discard the preview to pose by hand." : "Click a joint in the view and turn it to make a key.", NAMES + 12, this.head + ROW / 2 + 1);
    }
    const moving = this.drag?.what === "keys" ? this.drag : null;
    const top = holder.scrollTop - ROW;
    const low = top + holder.clientHeight + 2 * ROW;
    delete holder.dataset.key;
    keyed.forEach((r, n) => {
      const y0 = this.head + n * ROW;
      if (y0 < top || y0 > low) return;
      const y = row(y0, this.rowName(r), r !== "all" && studio.picked.has(r));
      const seen = new Map<number, boolean>();
      for (const s of this.spotsIn(r)) seen.set(s.frame, (seen.get(s.frame) ?? false) || this.picked.has(spotId(s)));
      for (const [frame, picked] of seen) {
        if (frame < from - 1 || frame > to + 1) continue;
        for (const f of moving && picked && moving.by ? (moving.copy ? [frame, frame + moving.by] : [frame + moving.by]) : [frame]) {
          const x = this.x(Math.min(last, Math.max(0, f)));
          ink.fillStyle = picked ? RED : r === "all" ? SOFT : "#8c3a2f";
          ink.beginPath();
          ink.moveTo(x, y - 6); ink.lineTo(x + 5, y); ink.lineTo(x, y + 6); ink.lineTo(x - 5, y);
          ink.fill();
          if (picked) { ink.strokeStyle = INK; ink.lineWidth = 1; ink.stroke(); }
          // Where the first key lies, for the steps under "How to".
          holder.dataset.key ??= `${Math.round(x)},${Math.round(y - holder.scrollTop)}`;
        }
      }
    });
    if (this.drag?.what === "box") {
      const { x, y, toX, toY } = this.drag;
      ink.fillStyle = "rgba(79, 147, 187, 0.18)";
      ink.strokeStyle = BLUE;
      ink.lineWidth = 1;
      ink.fillRect(x, y, toX - x, toY - y);
      ink.strokeRect(x, y, toX - x, toY - y);
    }
    const x = Math.round(this.x(studio.frame)) + 0.5;
    ink.strokeStyle = RED;
    ink.lineWidth = 1.5;
    ink.beginPath();
    ink.moveTo(x, 18);
    ink.lineTo(x, tall);
    ink.stroke();
    ink.fillStyle = RED;
    ink.beginPath();
    ink.moveTo(x - 6, 17); ink.lineTo(x + 6, 17); ink.lineTo(x, 25);
    ink.fill();
    ink.restore();
    for (const [name, y, strong] of names) {
      ink.font = `${strong ? 600 : 500} 13px Barlow`;
      ink.fillStyle = INK;
      ink.fillText(name, 10, y, NAMES - 14);
    }
  }
  private drawSound(ink: CanvasRenderingContext2D, y: number): void {
    const { media, studio } = this;
    const by = this.drag?.what === "sound" ? this.drag.by : 0;
    const { at } = media.sound!;
    const [a, b] = [this.x(at + by), this.x(at + by + media.seconds * studio.motion.fps)];
    ink.fillStyle = "rgba(79, 147, 187, 0.16)";
    ink.fillRect(a, y - 15, b - a, 30);
    ink.fillStyle = media.muted ? "#a5afb4" : BLUE;
    for (let x = Math.max(NAMES, Math.floor(a)); x < Math.min(b, this.holder.clientWidth); x += 2) {
      const loud = media.loudAt(this.frameAt(x) - by);
      ink.fillRect(x, y - loud * 14, 1.4, Math.max(1, loud * 28));
    }
  }
  private drawStrips(ink: CanvasRenderingContext2D, names: [string, number, boolean][], line: (y: number) => void): void {
    const { studio } = this;
    const lanes = this.lanes();
    const { fps } = studio.motion;
    for (let lane = this.upper; lane >= 0; lane--) {
      const y = this.laneTop(lane);
      line(y - 3);
      names.push([lane ? "Parts of the body" : "Main", y + LANE / 2, false]);
    }
    line(this.laneTop(0) + LANE + 1);
    const all = studio.now.strips.map((s) => this.moved(s)).sort((a, b) => a.at - b.at);
    let before = -1;
    for (const s of all) {
      const [a, b] = [this.x(s.at), this.x(endOf(s, fps))];
      const y = this.laneTop(lanes.get(s.id) ?? 0);
      const picked = s.id === this.strip;
      ink.fillStyle = picked ? "#cfe2ec" : s.joints ? "#f3dcc0" : "#dbe5e9";
      ink.strokeStyle = picked ? RED : s.joints ? "#b98949" : BLUE;
      ink.lineWidth = picked ? 2 : 1.25;
      ink.beginPath();
      ink.roundRect(a, y, Math.max(b - a, 3), LANE - 4, 4);
      ink.fill();
      ink.stroke();
      // Where two lie over each other, a slope shows that one goes over into the other.
      if (!s.joints) {
        if (before > a) { ink.fillStyle = "rgba(79, 147, 187, 0.4)"; ink.beginPath(); ink.moveTo(a, y + LANE - 4); ink.lineTo(before, y); ink.lineTo(before, y + LANE - 4); ink.fill(); }
        before = Math.max(before, b);
      }
      ink.strokeStyle = "rgba(30, 34, 38, 0.35)";
      ink.lineWidth = 1;
      for (let n = 1; n < s.times; n++) { const x = a + ((b - a) * n) / s.times; ink.beginPath(); ink.moveTo(x, y); ink.lineTo(x, y + LANE - 4); ink.stroke(); }
      const text = `${s.name}${s.speed === 1 ? "" : `, ${Math.round(s.speed * 100)}%`}${s.times > 1 ? `, ${s.times} times` : ""}`;
      ink.save();
      ink.beginPath();
      ink.rect(a, y, b - a, LANE);
      ink.clip();
      ink.fillStyle = INK;
      ink.font = "500 13px Barlow";
      ink.fillText(text, Math.max(a, NAMES) + 9, y + LANE / 2 - 2);
      ink.restore();
    }
    if (all.length === 1 && isWhole(all[0]!)) {
      ink.fillStyle = SOFT;
      ink.font = "13px Barlow";
      ink.fillText("Add an animation, or drag one here from the library, to play them one after another.", NAMES + 12, this.laneTop(0) + LANE + 16);
    }
  }
  private drawCurves(ink: CanvasRenderingContext2D, wide: number, names: [string, number, boolean][]): void {
    const { studio } = this;
    ink.font = "500 13px Barlow";
    if (studio.selected < 0 || !this.turns.length) {
      ink.fillStyle = SOFT;
      ink.fillText("Click a joint in the view to see how it turns.", NAMES + 12, RULER + 24);
      return;
    }
    const y = this.scale();
    names.push([studio.rig.bones[studio.selected]!.name, RULER + 14, true]);
    ink.strokeStyle = "#9aa7ad";
    ink.lineWidth = 1;
    ink.beginPath();
    ink.moveTo(NAMES, y(0));
    ink.lineTo(wide, y(0));
    ink.stroke();
    const now = Math.round(studio.frame);
    const [from, to] = this.sight;
    const every = Math.max(1, Math.floor((to - from) / Math.max(1, this.wide)));
    const unit = this.places ? " cm" : "°";
    for (const [k, [name, color]] of AXES.entries()) {
      ink.strokeStyle = ink.fillStyle = color;
      ink.lineWidth = 2;
      ink.beginPath();
      for (let f = Math.max(0, Math.floor(from)); f <= Math.min(this.turns.length - 1, Math.ceil(to)); f += every) ink.lineTo(this.x(f), y(this.turns[f]![k]!));
      ink.stroke();
      const held = this.drag?.what === "curve" && this.drag.axis === k ? this.drag : null;
      names.push([`${name} ${((this.turns[now]?.[k] ?? 0) + (held?.by ?? 0)).toFixed(1)}${unit}`, RULER + 38 + k * 20, false]);
      if (studio.preview) continue;
      for (const { frame: f } of this.spotsIn(studio.selected)) {
        ink.beginPath();
        ink.arc(this.x(f), y((this.turns[f]?.[k] ?? 0) + (held?.frame === f ? held.by : 0)), 5, 0, Math.PI * 2);
        ink.fill();
      }
    }
  }
}
