import { h, slider } from "./dom";
import { icon } from "./icons";
import { settings } from "./settings";
import type { Studio } from "./studio";

/*
 * A sound that plays along with the animation, and a video beside the character to copy from. Both
 * follow the timeline, and both are stored with the stage. Neither is part of undo.
 */

export interface KeptMedia {
  readonly name: string;
  readonly file: Blob;
  /** The frame of the stage it begins on. It may lie before the first. */
  readonly at: number;
  readonly volume?: number;
  /** Video: where in the stage it lies, as parts of it. */
  readonly box?: { readonly x: number; readonly y: number; readonly w: number };
  readonly solid?: number;
  readonly mirror?: boolean;
}

export class Media {
  sound: KeptMedia | null = null;
  video: KeptMedia | null = null;
  muted = false;
  private audio: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: { node: AudioBufferSourceNode; gain: GainNode; key: string } | null = null;
  private loud: Float32Array | null = null;
  private readonly film = h("video", { muted: true, playsInline: true, preload: "auto" });
  private readonly pane: HTMLElement;
  private url = "";

  constructor(private readonly studio: Studio, private readonly stage: HTMLElement) {
    const solid = slider({ label: "Shows through", min: 0.1, max: 1, step: 0.05, value: 1, show: (v) => `${Math.round(v * 100)}%`, onmove: (v) => { this.film.style.opacity = String(v); }, onset: (v) => this.changeVideo({ solid: v }) });
    const starts = h("input", { type: "number", step: "1", title: "The frame of the animation it begins on", onchange: () => this.changeVideo({ at: Math.round(starts.valueAsNumber || 0) }) });
    const head = h("header", {}, icon("grip"), h("span", { class: "tile-name" }, "Video to copy from"), h("span", { class: "gap" }),
      h("button", { class: "quiet-button", title: "Shows it the other way round, as in a mirror", onclick: () => this.changeVideo({ mirror: !this.video?.mirror }) }, "Mirror"),
      h("button", { class: "quiet-button", "aria-label": "Take the video away", title: "Take it away", onclick: () => void this.setVideo(null) }, icon("close")));
    const corner = h("div", { class: "corner" });
    this.pane = h("section", { class: "film", "aria-label": "Video to copy from", hidden: true }, head, this.film, h("div", { class: "film-set" }, h("label", {}, "Begins on frame", starts), solid), corner);
    stage.append(this.pane);
    this.dragBy(head, (dx, dy, was) => ({ x: Math.min(0.95, Math.max(0, was.x + dx)), y: Math.min(0.9, Math.max(0, was.y + dy)), w: was.w }));
    this.dragBy(corner, (dx, _, was) => ({ ...was, w: Math.min(0.9, Math.max(0.12, was.w + dx)) }));
    this.showSet = () => { starts.value = String(this.video?.at ?? 0); solid.value = this.video?.solid ?? 1; };
    studio.on(["frame", "play"], () => this.follow());
  }
  private readonly showSet: () => void;

  private dragBy(handle: HTMLElement, move: (dx: number, dy: number, was: NonNullable<KeptMedia["box"]>) => NonNullable<KeptMedia["box"]>): void {
    let from: { x: number; y: number; was: NonNullable<KeptMedia["box"]> } | null = null;
    let now: NonNullable<KeptMedia["box"]> | null = null;
    handle.addEventListener("pointerdown", (e) => { if ((e.target as Element).closest("button")) return; handle.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, was: this.box }; });
    handle.addEventListener("pointermove", (e) => {
      if (!from || !handle.hasPointerCapture(e.pointerId)) return;
      now = move((e.clientX - from.x) / this.stage.clientWidth, (e.clientY - from.y) / this.stage.clientHeight, from.was);
      this.put(now);
    });
    handle.addEventListener("pointerup", () => { if (now) this.changeVideo({ box: now }); from = now = null; });
  }
  private get box(): NonNullable<KeptMedia["box"]> { return this.video?.box ?? { x: 0.02, y: 0.12, w: 0.3 }; }
  private put({ x, y, w }: NonNullable<KeptMedia["box"]>): void { Object.assign(this.pane.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%` }); }

  /** Seconds the sound lasts. */
  get seconds(): number { return this.buffer?.duration ?? 0; }
  /** The sound as it was read, for working out lip movement and for videos. */
  get samples(): AudioBuffer | null { return this.buffer; }
  /** How loud the sound is on a frame of the stage, from 0 to 1. */
  loudAt(frame: number): number {
    if (!this.loud || !this.sound) return 0;
    const n = Math.floor(((frame - this.sound.at) / this.studio.motion.fps) * 100);
    return this.loud[n] ?? 0;
  }

  async setSound(kept: KeptMedia | null, keep = true): Promise<void> {
    this.silence();
    if (kept) {
      this.audio ??= new AudioContext();
      let buffer: AudioBuffer;
      try { buffer = await this.audio.decodeAudioData(await kept.file.arrayBuffer()); } catch { throw new Error(`"${kept.name}" could not be read as a sound. MP3, WAV, OGG, M4A and FLAC work.`); }
      this.buffer = buffer;
      const data = buffer.getChannelData(0);
      const step = Math.max(1, Math.floor(buffer.sampleRate / 100));
      const loud = new Float32Array(Math.ceil(data.length / step));
      let most = 1e-6;
      for (let n = 0; n < loud.length; n++) { let top = 0; for (let k = n * step; k < Math.min((n + 1) * step, data.length); k++) top = Math.max(top, Math.abs(data[k]!)); loud[n] = top; most = Math.max(most, top); }
      this.loud = loud.map((v) => v / most);
    } else this.buffer = this.loud = null;
    this.sound = kept;
    if (keep) await this.studio.store.keepBeside("sound", kept);
    this.studio.emit("media");
  }
  async changeSound(change: Partial<KeptMedia>): Promise<void> {
    if (!this.sound) return;
    this.sound = { ...this.sound, ...change };
    this.silence();
    this.studio.emit("media");
    await this.studio.store.keepBeside("sound", this.sound);
  }
  async setVideo(kept: KeptMedia | null, keep = true): Promise<void> {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = kept ? URL.createObjectURL(kept.file) : "";
    if (kept) {
      this.film.src = this.url;
      await new Promise<void>((ok, fail) => {
        this.film.onloadeddata = () => ok();
        this.film.onerror = () => fail(new Error(`"${kept.name}" could not be played. MP4 (H.264) and WebM work everywhere.`));
      });
    } else this.film.removeAttribute("src");
    this.video = kept;
    this.showVideo();
    if (keep) await this.studio.store.keepBeside("video", kept);
    this.studio.emit("media");
  }
  changeVideo(change: Partial<KeptMedia>): void {
    if (!this.video) return;
    this.video = { ...this.video, ...change };
    this.showVideo();
    void this.studio.store.keepBeside("video", this.video);
  }
  /** The video itself, for reading movement from it. */
  get player(): HTMLVideoElement { return this.film; }
  private showVideo(): void {
    this.pane.hidden = !this.video;
    if (!this.video) return;
    this.put(this.box);
    this.film.style.opacity = String(this.video.solid ?? 1);
    this.film.style.transform = this.video.mirror ? "scaleX(-1)" : "";
    this.showSet();
    this.follow();
  }

  /** Puts the sound and the video where the timeline is. */
  private follow(): void {
    const { studio } = this;
    const seconds = (at: number) => (studio.frame - at) / studio.shown.fps;
    if (this.video) {
      const t = Math.min(Math.max(seconds(this.video.at), 0), this.film.duration || 0);
      if (studio.playing) {
        this.film.playbackRate = studio.speed;
        if (Math.abs(this.film.currentTime - t) > 0.12) this.film.currentTime = t;
        if (this.film.paused && t < (this.film.duration || 0)) void this.film.play().catch(() => {});
      } else {
        this.film.pause();
        if (Math.abs(this.film.currentTime - t) > 0.004) this.film.currentTime = t;
      }
    }
    if (!this.sound || !this.buffer || !this.audio || this.muted) { this.silence(); return; }
    const t = seconds(this.sound.at);
    if (!studio.playing) { this.silence(); if (settings().scrub) this.click(t); return; }
    // It keeps its own time, and is only put right when the timeline jumped.
    const key = `${studio.speed}`;
    const due = this.source ? (this.audio.currentTime - this.began.time) * studio.speed + this.began.at : -1;
    if (this.source?.key === key && Math.abs(due - t) < 0.08) return;
    this.silence();
    if (t >= this.buffer.duration) return;
    const node = new AudioBufferSourceNode(this.audio, { buffer: this.buffer, playbackRate: studio.speed });
    const gain = new GainNode(this.audio, { gain: this.sound.volume ?? 1 });
    node.connect(gain).connect(this.audio.destination);
    void this.audio.resume();
    node.start(this.audio.currentTime + Math.max(0, -t) / studio.speed, Math.max(0, t));
    this.source = { node, gain, key };
    this.began = { time: this.audio.currentTime, at: t };
  }
  private began = { time: 0, at: 0 };
  private clicked = -1;
  /** A short piece of the sound while the timeline is dragged. */
  private click(t: number): void {
    const { audio, buffer, sound } = this;
    if (!audio || !buffer || !sound || t < 0 || t >= buffer.duration || Math.abs(t - this.clicked) < 0.01 || !document.querySelector(".sheet:active")) { this.clicked = t; return; }
    this.clicked = t;
    const node = new AudioBufferSourceNode(audio, { buffer });
    const gain = new GainNode(audio, { gain: (sound.volume ?? 1) * 0.8 });
    node.connect(gain).connect(audio.destination);
    void audio.resume();
    node.start(audio.currentTime, t, 0.06);
  }
  private silence(): void { try { this.source?.node.stop(); } catch { /* It has ended by itself. */ } this.source = null; }
  mute(): void { this.muted = !this.muted; if (this.muted) this.silence(); this.studio.emit("media"); this.follow(); }

  async load(): Promise<void> {
    for (const what of ["sound", "video"] as const) {
      const kept = await this.studio.store.beside(what);
      if (!kept) continue;
      try { await (what === "sound" ? this.setSound(kept as KeptMedia, false) : this.setVideo(kept as KeptMedia, false)); } catch (error) { console.warn(error); }
    }
  }
}
