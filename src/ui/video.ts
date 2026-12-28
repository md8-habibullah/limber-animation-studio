import { type Doubt, doubtsIn, moveLike, READ_SET, type ReadSet, type Seen, type SeenPerson } from "../labs/mocap";
import { check, filesButton, h, percent, pick, slider } from "./dom";
import type { Media } from "./media";
import { verdict } from "./panels";
import { closeVideo, goTo, lookAt, openVideo } from "./seeing";
import { fitMotion, type Studio } from "./studio";

/** The lines drawn over the picture while it is read. */
const LINES = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30], [0, 7], [0, 8]] as const;
const MOST = 60;

export interface Asked extends Partial<ReadSet> {
  readonly from?: number | undefined;
  readonly to?: number | undefined;
  readonly fps?: number | undefined;
  readonly who?: readonly [number, number] | undefined;
  readonly everyone?: boolean | undefined;
}

/** Reads the movement out of a video, for the character on the stage. */
export async function fromVideo(studio: Studio, file: Blob, name: string, asked: Asked, signal?: AbortSignal, progress?: (part: number) => void) {
  const video = await openVideo(file);
  try {
    const to = Math.min(asked.to ?? video.duration, video.duration);
    const from = Math.max(0, asked.from ?? 0);
    if (to - from < 0.1) throw new Error("Choose a longer part of the video.");
    if (to - from > MOST) throw new Error(`Choose a part of at most ${MOST} seconds. This one is ${Math.round(to - from)}.`);
    const set = { ...READ_SET, ...Object.fromEntries(Object.entries(asked).filter(([k, v]) => k in READ_SET && v !== undefined)) } as ReadSet;
    const all = await lookAt(video, { from, to, fps: asked.fps ?? 30, hands: set.hands, face: set.face, who: asked.who, everyone: asked.everyone, signal, progress });
    return all.map((seen, n) => ({ seen, ...solved(studio, seen, set, all.length > 1 ? `${name}, person ${n + 1}` : name) }));
  } finally { closeVideo(video); }
}
/** The movement on the library's skeleton, handed to the character on the stage. */
function solved(studio: Studio, seen: Seen, set: ReadSet, name: string) {
  if (studio.body.fourLegged) throw new Error("A video of a person moves a person. Choose a character that stands on two legs.");
  const { motion, doubts } = moveLike(studio.library.rig, seen, set, name);
  const fitted = fitMotion(motion, studio.library.rig, studio.rig);
  const made = { ...fitted, name, ...(motion.face && { face: motion.face }) };
  doubtsIn.set(made, doubts);
  return { motion: made, doubts };
}

export function videoPanel(studio: Studio, media: Media): HTMLElement {
  let video: HTMLVideoElement | null = null;
  let file: File | null = null;
  let people: Seen[] = [];
  let shown = 0;
  let everyone = false;
  let who: readonly [number, number] | undefined;
  let stop: AbortController | null = null;
  let set: ReadSet = READ_SET;
  let fps = 30;
  const made = new WeakSet<object>();
  const name = () => (file?.name ?? "Video").replace(/\.\w+$/, "");

  const picture = h("canvas", { class: "video-picture", width: 640, height: 360, title: "Click the person to follow" });
  const pen = picture.getContext("2d")!;
  const draw = (from: CanvasImageSource, found: readonly SeenPerson[]) => {
    pen.drawImage(from, 0, 0, picture.width, picture.height);
    const t = picture.height;
    for (const person of found) for (const [a, b] of LINES) {
      const [p, q] = [a, b].map((i) => [person.flat[i * 2]! * t, (1 - person.flat[i * 2 + 1]!) * t] as const) as [readonly [number, number], readonly [number, number]];
      pen.lineWidth = Math.max(2, t / 150);
      pen.lineCap = "round";
      // Red is what could not be seen well.
      pen.strokeStyle = Math.min(person.sure[a]!, person.sure[b]!) < 0.45 ? "#c8402e" : "#7ab8e0";
      pen.beginPath();
      pen.moveTo(...p);
      pen.lineTo(...q);
      pen.stroke();
    }
    if (who && !found.length && !everyone) {
      pen.lineWidth = 3;
      pen.strokeStyle = "#7ab8e0";
      pen.beginPath();
      pen.arc(who[0] * picture.width, who[1] * picture.height, t / 14, 0, Math.PI * 2);
      pen.stroke();
    }
  };
  picture.onclick = (e) => {
    if (!video || stop) return;
    const r = picture.getBoundingClientRect();
    who = [(e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height];
    void showAt(from.valueAsNumber);
  };
  const showAt = async (time: number) => { if (!video || stop) return; await goTo(video, time || 0); if (video && !stop) draw(video, []); };
  const second = (label: string) => h("input", { type: "number", min: "0", step: "0.1", "aria-label": label, onchange: (e: Event) => void showAt((e.target as HTMLInputElement).valueAsNumber) });
  const [from, to] = [second("Begins at, in seconds"), second("Ends at, in seconds")];

  const take = (chosen: File) => void studio.attempt(async () => {
    const next = await openVideo(chosen);
    // The one that is being read is let go first.
    stop?.abort();
    while (stop) await new Promise((ok) => setTimeout(ok, 50));
    if (video) closeVideo(video);
    [video, file, people, who] = [next, chosen, [], undefined];
    [picture.width, picture.height] = [640, Math.round((640 * next.videoHeight) / next.videoWidth)];
    from.value = "0";
    to.value = String(Math.floor(Math.min(next.duration, 20) * 10) / 10);
    await showAt(0);
    refresh();
  });

  const bar = h("progress", { max: 1, value: 0 });
  const said = h("p", { class: "hint", role: "status" });
  const list = h("ul", { class: "doubts" });
  const called = (n: number) => (people.length > 1 ? `${name()}, person ${n + 1}` : name());
  const solve = () => {
    const seen = people[shown];
    if (!seen) return;
    const { motion, doubts } = solved(studio, seen, set, called(shown));
    made.add(motion);
    studio.setPreview(motion);
    showDoubts(doubts);
  };
  const showDoubts = (doubts: readonly Doubt[]) => list.replaceChildren(...doubts.slice(0, 40).map((d) => h("li", {}, h("button", { class: "quiet-button", title: "Goes there", onclick: () => { studio.setPlaying(false); studio.seek(d.from); } }, `${d.what}, frames ${d.from} to ${d.to}`))));
  const read = () => void studio.attempt(async () => {
    if (!video || stop) return;
    const [a, b] = [from.valueAsNumber || 0, to.valueAsNumber || video.duration];
    if (b - a < 0.1) throw new Error("The end has to come after the beginning.");
    if (b - a > MOST) throw new Error(`Choose a part of at most ${MOST} seconds.`);
    stop = new AbortController();
    const began = performance.now();
    said.textContent = "Getting ready. The first time takes a little longer.";
    bar.value = 0;
    refresh();
    try {
      people = await lookAt(video, { from: a, to: Math.min(b, video.duration), fps, hands: set.hands, face: set.face, who, everyone, signal: stop.signal, progress: (part, canvas, found) => {
        bar.value = part;
        const left = ((performance.now() - began) / part) * (1 - part) / 1000;
        said.textContent = `${Math.round(part * 100)}%${part > 0.08 && left > 3 ? `, about ${Math.ceil(left)} seconds left` : ""}`;
        draw(canvas, found);
      } });
      said.textContent = "";
      shown = 0;
      solve();
      const n = list.childElementCount;
      studio.say(n ? "Read. Look at the red places on the timeline, there the person could not be seen well." : "Read. Play it, then keep it or discard it.");
      studio.setPlaying(true);
    } catch (error) {
      said.textContent = "";
      if (!stop.signal.aborted) throw error;
    } finally { stop = null; refresh(); }
  });
  const change = (to: Partial<ReadSet>) => { set = { ...set, ...to }; if (people.length && studio.preview && made.has(studio.preview)) void studio.attempt(solve); };

  const choose = filesButton("Choose a video", ([f]) => take(f!), { accept: "video/*,.mp4,.webm,.mov,.mkv" });
  const beside = h("button", { onclick: () => { if (media.video) take(new File([media.video.file], media.video.name)); } }, "Use the video beside the character");
  const go = h("button", { class: "primary", onclick: read }, "Read the movement");
  const halt = h("button", { onclick: () => stop?.abort() }, "Stop");
  const compare = h("button", { class: "quiet-button", title: "Puts the video beside the character, so both can be compared", onclick: () => void studio.attempt(async () => { if (file) await media.setVideo({ name: file.name, file, at: -Math.round((from.valueAsNumber || 0) * studio.shown.fps) }); }) }, "Show the video beside the character");
  const part = h("div", { class: "inline" }, h("label", {}, "From", from), h("label", {}, "to", to), h("span", { class: "quiet" }, "seconds"));
  const rate = pick("Pictures a second", [["24", "24"], ["30", "30"], ["60", "60, for quick movement"]] as const, "30", (v) => { fps = Number(v); });
  rate.classList.add("expert");
  const crowd = h("div", { class: "tool-part" });
  const what = h("div", { class: "tool-part" }, check("Everyone in the picture", false, (on) => { everyone = on; void showAt(from.valueAsNumber); }, "Reads up to four people at once. Takes longer"), check("Hands and fingers", set.hands, (hands) => change({ hands })), check("Face", set.face, (face) => change({ face })));
  const how = h("div", { class: "tool-part" },
    slider({ label: "Calm", min: 0, max: 3, step: 0.1, value: set.calm, show: percent, title: "Takes out trembling. Too much makes quick movement soft", onset: (calm) => change({ calm }) }),
    check("Hold planted feet", set.feet, (feet) => change({ feet })),
    check("Stay on the spot", set.spot, (spot) => change({ spot })),
    check("Begin facing forward", set.front, (front) => change({ front })),
    slider({ label: "Camera looked down by", min: -30, max: 60, step: 1, value: 0, show: (v) => `${v}°`, title: "Move this when the character leans although the person stood upright", onset: (tilt) => change({ tilt }) }));
  const mine = verdict(studio, "Keep the movement", "Animate from a video");
  const refresh = () => {
    picture.hidden = part.hidden = what.hidden = rate.hidden = !video;
    go.hidden = !video || Boolean(stop);
    halt.hidden = bar.hidden = !stop;
    compare.hidden = !people.length || Boolean(stop);
    beside.hidden = !media.video || Boolean(stop);
    const own = Boolean(people.length && !stop);
    crowd.hidden = !own || people.length < 2;
    if (!crowd.hidden) crowd.replaceChildren(
      pick("Shows", people.map((_, n) => [String(n), `Person ${n + 1} from the left`] as const), String(shown), (v) => { shown = Number(v); void studio.attempt(solve); }),
      h("div", { class: "buttons" }, h("button", { onclick: () => void studio.attempt(async () => {
        await studio.keep(people.map((seen, n) => solved(studio, seen, set, called(n)).motion));
        studio.say(`Kept ${people.length} movements in My animations.`);
      }) }, "Save everyone to My animations")));
    how.hidden = !own;
    list.hidden = !own;
    for (const i of [from, to]) i.disabled = Boolean(stop);
  };
  studio.on("media", refresh);
  const panel = h("div", { class: "tool", "data-help": "video" }, h("h2", {}, "From a video"),
    h("p", { class: "hint" }, "Films of one person, seen from head to feet by a camera that stands still, work best. The video stays on this computer."),
    h("div", { class: "buttons" }, choose, beside), picture, part, rate, what, h("div", { class: "buttons" }, go, halt), bar, said, crowd, mine, how, list, compare);
  panel.addEventListener("shown", refresh);
  panel.addEventListener("left", () => stop?.abort());
  panel.addEventListener("video", (e) => take((e as CustomEvent<File>).detail));
  refresh();
  return panel;
}
