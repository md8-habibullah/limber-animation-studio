import { Euler, Quaternion } from "three";
import type { Ease } from "../core/layers";
import { Pose } from "../core/pose";
import { type Contact, findContacts } from "../labs/physics";
import { h } from "./dom";
import { tip } from "./keys";
import type { Step, Studio } from "./studio";

const NAMES = 132;
const RULER = 26;
const ROW = 22;
const INK = "#1e2226";
const PALE = "#c3ccd0";
const BLUE = "#4f93bb";
const RED = "#d5442f";
const DEG = 180 / Math.PI;
const AXES = [["X", "#b8402e"], ["Y", "#4b7f36"], ["Z", "#2c6b9e"]] as const;

/** The paper sheet under the view: frames across, one row a joint. */
export class Timeline {
  readonly element: HTMLElement;
  private readonly sheet = h("canvas", { class: "sheet", tabIndex: 0, "aria-label": "Timeline. Left and right arrows move one frame." });
  private readonly holder = h("div", { class: "sheet-holder" }, this.sheet);
  private feet: Contact[] = [];
  private queued = false;
  /** Shows how the picked joint turns instead of the rows of keys. */
  private curves = false;
  private turns: number[][] = [];
  private drag: { bone: number; from: number; to: number } | { axis: number; frame: number; by: number } | null = null;

  constructor(private readonly studio: Studio) {
    const play = h("button", { class: "play", title: tip("play", "Play or pause"), onclick: () => studio.setPlaying(!studio.playing) });
    const frame = h("input", { type: "number", min: "0", class: "frame", title: "Current frame", onchange: () => { studio.setPlaying(false); studio.seek(frame.valueAsNumber || 0); } });
    const of = h("span", { class: "quiet" });
    const undo = h("button", { onclick: () => studio.undo() }, "Undo");
    const redo = h("button", { onclick: () => studio.redo() }, "Redo");
    const speed = h("select", { title: "Speed", onchange: () => { studio.speed = Number(speed.value); } },
      ["0.25", "0.5", "1", "1.5", "2"].map((v) => h("option", { value: v, selected: v === "1" }, `${v}×`)));
    const repeat = h("input", { type: "checkbox", checked: true, onchange: () => { studio.repeat = repeat.checked; } });
    const key = h("button", { title: tip("key_joint", "Key the picked joint on this frame"), onclick: () => this.keySelected() }, "Key joint");
    const drop = h("button", { title: tip("delete_key", "Delete the picked joint's keys on this frame"), onclick: () => this.dropKeys() }, "Delete key");
    const ease = h("select", { title: "How the picked joint goes on from this key to the next", onchange: () => studio.easeKeys(studio.selected, Math.round(studio.frame), ease.value as Ease) },
      ([["smooth", "Smooth"], ["linear", "Even"], ["step", "Hold"]] as const).map(([v, name]) => h("option", { value: v }, name)));
    const curves = h("button", { "aria-pressed": "false", title: "Show how the picked joint turns", onclick: () => {
      this.curves = !this.curves;
      curves.setAttribute("aria-pressed", String(this.curves));
      this.readTurns();
      this.redraw();
    } }, "Curves");
    this.element = h("section", { class: "timeline", "aria-label": "Timeline" },
      h("div", { class: "bar" }, play, frame, of, speed, h("label", { class: "check" }, repeat, "Repeat"),
        h("span", { class: "gap" }), ease, curves, key, drop, undo, redo),
      this.holder);

    const refresh = () => {
      play.textContent = studio.playing ? "Pause" : "Play";
      if (document.activeElement !== frame) frame.value = String(Math.round(studio.frame));
      of.textContent = `of ${studio.last}, ${(studio.last / studio.shown.fps).toFixed(2)} s`;
      key.disabled = studio.selected < 0 || studio.playing || Boolean(studio.preview);
      drop.disabled = key.disabled || !this.hasKey(studio.selected, Math.round(studio.frame));
      ease.hidden = drop.disabled;
      if (!ease.hidden) { const layer = studio.layers[studio.layer]!; ease.value = (layer.rot.get(studio.selected) ?? layer.pos.get(studio.selected))!.find((k) => k.frame === Math.round(studio.frame))?.ease ?? "smooth"; }
      const [back, on] = [studio.undoStep, studio.redoStep];
      const said = (s: Step) => `${s.label}${s.by ? `, by ${s.by}` : ""}`;
      undo.disabled = !back;
      redo.disabled = !on;
      undo.title = back ? tip("undo", `Undo: ${said(back)}`) : "Nothing to undo";
      redo.title = on ? tip("redo", `Redo: ${said(on)}`) : "Nothing to redo";
      this.redraw();
    };
    studio.on(["frame", "play", "selection", "history"], refresh);
    const listen = () => { this.feet = findContacts(studio.rig, studio.baked(), true); this.readTurns(); refresh(); };
    studio.on("selection", () => { this.readTurns(); this.redraw(); });
    studio.on("motion", listen);
    this.feet = findContacts(studio.rig, studio.baked(), true);
    new ResizeObserver(() => this.redraw()).observe(this.holder);
    this.scrub();
    refresh();
  }

  keySelected(): void {
    const { studio } = this;
    if (studio.selected < 0 || studio.preview) return;
    void studio.attempt(() => {
      studio.keyPose("Key joint", studio.poseAt(Math.round(studio.frame), new Pose(studio.rig)), new Set([studio.selected]));
    });
  }
  dropKeys(): void {
    if (this.hasKey(this.studio.selected, Math.round(this.studio.frame))) this.studio.deleteKeys(this.studio.selected);
  }
  /** Goes to the next key or the one before: of the picked joint, or of any when none is picked. */
  goToKey(way: 1 | -1): void {
    const { studio } = this;
    const layer = studio.layers[studio.layer]!;
    const frames = [layer.rot, layer.pos].flatMap((c) => [...c].flatMap(([bone, keys]) => (studio.selected < 0 || bone === studio.selected ? keys.map((k) => k.frame) : [])));
    const now = Math.round(studio.frame);
    const next = frames.filter((f) => (way > 0 ? f > now : f < now)).reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a), Infinity);
    if (next === Infinity) return;
    studio.setPlaying(false);
    studio.seek(next);
  }
  private hasKey(bone: number, frame: number): boolean {
    const layer = this.studio.layers[this.studio.layer]!;
    return [layer.rot, layer.pos].some((c) => c.get(bone)?.some((k) => k.frame === frame));
  }

  /** The picked joint's turn from rest on every frame, in degrees, without jumps past 180. */
  private readTurns(): void {
    const { studio } = this;
    this.turns = [];
    if (!this.curves || studio.selected < 0) return;
    const pose = new Pose(studio.rig);
    const rest = new Quaternion().fromArray(studio.rig.bones[studio.selected]!.restRot).invert();
    for (let f = 0; f <= studio.last; f++) {
      studio.poseAt(f, pose);
      const e = new Euler().setFromQuaternion(rest.clone().multiply(new Quaternion().fromArray(pose.rot, studio.selected * 4)));
      const before = this.turns[f - 1];
      this.turns.push([e.x, e.y, e.z].map((v, k) => { let d = v * DEG; while (before && d - before[k]! > 180) d -= 360; while (before && d - before[k]! < -180) d += 360; return d; }));
    }
  }
  /** Turns degrees into a height on the sheet. */
  private scale(): (degrees: number) => number {
    const all = this.turns.flat();
    const [low, high] = [Math.min(...all, -5), Math.max(...all, 5)];
    const room = Math.max(60, this.holder.clientHeight - RULER - 26);
    return (d) => RULER + 13 + ((high - d) / (high - low)) * room;
  }
  private keysOf(bone: number): number[] {
    const layer = this.studio.layers[this.studio.layer]!;
    return [...new Set([...(layer.rot.get(bone) ?? []), ...(layer.pos.get(bone) ?? [])].map((k) => k.frame))];
  }
  private rows(): number[] {
    const { studio } = this;
    const layer = studio.layers[studio.layer]!;
    return studio.preview ? [] : [...new Set([...layer.rot.keys(), ...layer.pos.keys()])].sort((a, b) => a - b);
  }
  /** The key under the pointer, if there is one. */
  private grab(e: PointerEvent): Timeline["drag"] {
    const { studio } = this;
    if (studio.preview) return null;
    if (this.curves) {
      if (studio.selected < 0) return null;
      const y = this.scale();
      for (const frame of this.keysOf(studio.selected))
        for (const axis of [0, 1, 2]) if (Math.hypot(this.x(frame) - e.offsetX, y(this.turns[frame]?.[axis] ?? 1e9) - e.offsetY) < 8) return { axis, frame, by: 0 };
      return null;
    }
    const bone = this.rows()[Math.floor((e.offsetY - RULER) / ROW) - (studio.body.fourLegged ? 4 : 2)];
    const frame = bone === undefined ? undefined : this.keysOf(bone).find((f) => Math.abs(this.x(f) - e.offsetX) < 8);
    return bone === undefined || frame === undefined ? null : { bone, from: frame, to: frame };
  }

  private x(frame: number): number {
    const wide = this.holder.clientWidth - NAMES - 24;
    return NAMES + 12 + (this.studio.last ? (frame / this.studio.last) * wide : 0);
  }
  private scrub(): void {
    const go = (e: PointerEvent) => {
      const wide = this.holder.clientWidth - NAMES - 24;
      this.studio.seek(Math.round(((e.offsetX - NAMES - 12) / wide) * this.studio.last));
    };
    const frameAt = (e: PointerEvent) => Math.min(this.studio.last, Math.max(0, Math.round(((e.offsetX - NAMES - 12) / (this.holder.clientWidth - NAMES - 24)) * this.studio.last)));
    let y0 = 0;
    this.sheet.addEventListener("pointerdown", (e) => {
      if (e.offsetX < NAMES) return;
      this.sheet.setPointerCapture(e.pointerId);
      this.studio.setPlaying(false);
      this.drag = this.grab(e);
      y0 = e.offsetY;
      if (!this.drag) { go(e); return; }
      if ("bone" in this.drag) { this.studio.select(this.drag.bone); this.studio.seek(this.drag.from); } else this.studio.seek(this.drag.frame);
    });
    this.sheet.addEventListener("pointermove", (e) => {
      if (!this.sheet.hasPointerCapture(e.pointerId)) { this.sheet.style.cursor = this.grab(e) ? "grab" : ""; return; }
      if (!this.drag) { go(e); return; }
      if ("bone" in this.drag) this.drag.to = frameAt(e);
      else { const y = this.scale(); this.drag.by = (y0 - e.offsetY) / (y(0) - y(1)); }
      this.redraw();
    });
    const drop = () => {
      const { drag, studio } = this;
      this.drag = null;
      if (!drag) return;
      if ("bone" in drag) { if (drag.to !== drag.from) { studio.moveKeys(drag.bone, drag.from, drag.to); studio.seek(drag.to); } }
      else if (Math.abs(drag.by) > 0.05) {
        const bone = studio.selected;
        const pose = studio.poseAt(drag.frame, new Pose(studio.rig));
        const turn = this.turns[drag.frame]!.map((v, k) => (v + (k === drag.axis ? drag.by : 0)) / DEG) as [number, number, number];
        new Quaternion().fromArray(studio.rig.bones[bone]!.restRot).multiply(new Quaternion().setFromEuler(new Euler(...turn))).toArray(pose.rot, bone * 4);
        void studio.attempt(() => studio.keyPose("Bend a curve", pose, new Set([bone])));
      }
      this.redraw();
    };
    this.sheet.addEventListener("pointerup", drop);
    this.sheet.addEventListener("pointercancel", () => { this.drag = null; this.redraw(); });
  }

  private redraw(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.draw(); });
  }
  private draw(): void {
    const { studio, holder, sheet } = this;
    const keyed = this.curves ? [] : this.rows();
    const steps: readonly (readonly [Contact["side"], boolean, string])[] = studio.body.fourLegged
      ? [["l", false, "Left hind down"], ["r", false, "Right hind down"], ["l", true, "Left front down"], ["r", true, "Right front down"]]
      : [["l", false, "Left foot down"], ["r", false, "Right foot down"]];
    const wide = holder.clientWidth;
    const tall = this.curves ? holder.clientHeight : Math.max(holder.clientHeight, RULER + ROW * (steps.length + Math.max(keyed.length, 1)) + 6);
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

    const gap = studio.last ? this.x(1) - this.x(0) : wide;
    const every = [1, 5, 10, 20, 50, 100].find((n) => n * gap >= 34) ?? 200;
    for (let f = 0; f <= studio.last; f++) {
      const named = f % every === 0;
      if (!named && gap < 5) continue;
      const x = Math.round(this.x(f)) + 0.5;
      ink.strokeStyle = named ? "#9fb9c6" : "#d3dadc";
      ink.lineWidth = 1;
      ink.beginPath();
      ink.moveTo(x, RULER - (named ? 7 : 3));
      ink.lineTo(x, tall);
      ink.stroke();
      if (!named) continue;
      ink.font = "500 12px Barlow";
      ink.fillStyle = INK;
      ink.textAlign = "center";
      ink.fillText(String(f), x, 10);
    }
    ink.textAlign = "left";
    const row = (n: number, name: string, strong = false) => {
      const y = RULER + n * ROW;
      ink.strokeStyle = PALE;
      ink.beginPath();
      ink.moveTo(0, y + 0.5);
      ink.lineTo(wide, y + 0.5);
      ink.stroke();
      ink.font = `${strong ? 600 : 500} 13px Barlow`;
      ink.fillStyle = INK;
      ink.fillText(name, 10, y + ROW / 2 + 1, NAMES - 14);
      return y + ROW / 2;
    };
    if (this.curves) this.drawCurves(ink, wide);
    const rows = (this.curves ? [] : steps).map(([side, front, name], n) => ({ side, front, y: row(n, name) }));
    ink.fillStyle = BLUE;
    for (const { side, front, y } of rows)
      for (const c of this.feet.filter((k) => k.side === side && k.front === front)) ink.fillRect(this.x(c.from), y - 3, Math.max(this.x(c.to) - this.x(c.from), 3), 6);

    if (!keyed.length && !this.curves) {
      row(steps.length, "Keys");
      ink.fillStyle = "#5b666d";
      ink.font = "13px Barlow";
      ink.fillText(studio.preview ? "Keep or discard the preview to pose by hand." : "Click a joint in the view and turn it to make a key.", NAMES + 12, RULER + ROW * (steps.length + 0.5) + 1);
    }
    keyed.forEach((bone, n) => {
      const y = row(n + steps.length, studio.rig.bones[bone]!.name, bone === studio.selected);
      ink.fillStyle = bone === studio.selected ? RED : "#8c3a2f";
      const held = this.drag && "bone" in this.drag && this.drag.bone === bone ? this.drag : null;
      for (const key of this.keysOf(bone)) {
        const f = held?.from === key ? held.to : key;
        const x = this.x(f);
        ink.beginPath();
        ink.moveTo(x, y - 6);
        ink.lineTo(x + 5, y);
        ink.lineTo(x, y + 6);
        ink.lineTo(x - 5, y);
        ink.fill();
      }
    });
    const x = Math.round(this.x(studio.frame)) + 0.5;
    ink.strokeStyle = RED;
    ink.lineWidth = 1.5;
    ink.beginPath();
    ink.moveTo(x, 18);
    ink.lineTo(x, tall);
    ink.stroke();
    ink.fillStyle = RED;
    ink.beginPath();
    ink.moveTo(x - 6, 17);
    ink.lineTo(x + 6, 17);
    ink.lineTo(x, 25);
    ink.fill();
  }

  private drawCurves(ink: CanvasRenderingContext2D, wide: number): void {
    const { studio } = this;
    ink.font = "500 13px Barlow";
    if (studio.selected < 0 || !this.turns.length) {
      ink.fillStyle = "#5b666d";
      ink.fillText("Click a joint in the view to see how it turns.", NAMES + 12, RULER + 24);
      return;
    }
    const y = this.scale();
    ink.fillStyle = INK;
    ink.fillText(studio.rig.bones[studio.selected]!.name, 10, RULER + 14, NAMES - 14);
    ink.strokeStyle = "#9aa7ad";
    ink.beginPath();
    ink.moveTo(NAMES, y(0));
    ink.lineTo(wide, y(0));
    ink.stroke();
    const now = Math.round(studio.frame);
    for (const [k, [name, color]] of AXES.entries()) {
      ink.strokeStyle = ink.fillStyle = color;
      ink.lineWidth = 2;
      ink.beginPath();
      this.turns.forEach((t, f) => ink.lineTo(this.x(f), y(t[k]!)));
      ink.stroke();
      const held = this.drag && "axis" in this.drag && this.drag.axis === k ? this.drag : null;
      ink.fillText(`${name} ${((this.turns[now]?.[k] ?? 0) + (held?.by ?? 0)).toFixed(1)}°`, 10, RULER + 38 + k * 20);
      if (studio.preview) continue;
      for (const f of this.keysOf(studio.selected)) {
        ink.beginPath();
        ink.arc(this.x(f), y((this.turns[f]?.[k] ?? 0) + (held?.frame === f ? held.by : 0)), 5, 0, Math.PI * 2);
        ink.fill();
      }
    }
  }
}
