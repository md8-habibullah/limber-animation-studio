import type { Studio } from "./studio";
import type { Viewport } from "./viewport";
import { exported } from "./computer";
import { draggable, h } from "./dom";
import { openHelp } from "./help";
import { icon } from "./icons";

/*
 * A card with a few steps, and the same red numbers on the real controls, as in the pictures of the
 * manual. Every panel has one behind "How to", and a newcomer is led through a first animation.
 */
type Where = string | (() => DOMRect | null);
export interface Step {
  /** Words between two stars are bold. */
  readonly say: string;
  /** A selector, with the beginning of its text after " :: " and a place on it after "@", or a place on the screen. */
  readonly at?: Where;
  /** Whether it is done. Without it, a click on the place counts. */
  readonly done?: () => boolean;
}
export interface Card { readonly title: string; readonly steps: readonly Step[]; readonly good?: string; /** Its page of the manual. */ readonly page: string; /** Shows one number at a time. */ readonly lead?: true }

const PLACE = "limber.guided";
/** How often a newcomer was asked, or "yes" once that is settled. A browser that keeps nothing never asks. */
const kept = (): string | null => { try { return localStorage.getItem(PLACE); } catch { return "yes"; } };
/** Whether a newcomer was asked and has not gone through the guide or put it away, such as after a reload in the middle. */
export const stillNew = (): boolean => Number(kept() ?? NaN) < 3;
const keep = (what: string) => { try { localStorage.setItem(PLACE, what); } catch { /* Then it is asked again next time. */ } };
const bold = (text: string): (Node | string)[] => text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? h("b", {}, part) : part));

function rectOf(at: Where | undefined): DOMRect | null {
  if (!at) return null;
  if (typeof at !== "string") return at();
  const el = elementAt(at);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  // What is scrolled out of its panel gets no number.
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    if (getComputedStyle(up).overflow === "visible") continue;
    const box = up.getBoundingClientRect();
    if (r.top + 8 > box.bottom || r.bottom - 8 < box.top || r.left + 8 > box.right || r.right - 8 < box.left) return null;
  }
  const [, x, xs, y, ys] = /@(\d+)(%?),(\d+)(%?)$/.exec(at) ?? [];
  return x && y ? new DOMRect(r.left + (xs ? (r.width * Number(x)) / 100 : Number(x)), r.top + (ys ? (r.height * Number(y)) / 100 : Number(y)), 1, 1) : r;
}
/** The first control in sight that a step points at. */
export function elementAt(at: string): HTMLElement | null {
  const [within = "", text] = at.replace(/@\d+%?,\d+%?$/, "").split(" :: ");
  return [...document.querySelectorAll<HTMLElement>(within)].find((e) => e.checkVisibility() && (!text || e.textContent!.trim().startsWith(text))) ?? null;
}

export class Guide {
  private readonly card = h("section", { class: "guide", "aria-label": "How to" });
  private readonly marks = h("div", { class: "guide-marks", "aria-hidden": "true" });
  private now: Card | null = null;
  private ticked = new Set<number>();
  private clock = 0;
  /** Told when a card opens or closes. */
  onchange: () => void = () => {};

  constructor(private readonly stage: HTMLElement) {
    this.card.popover = "manual";
    this.marks.popover = "manual";
    document.body.append(this.marks, this.card);
    draggable(this.card, "header");
    this.card.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } });
    addEventListener("pointerdown", (e) => {
      if (!this.now) return;
      const target = e.target as Element;
      const n = this.next;
      this.now.steps.forEach((s, i) => {
        if (s.done || typeof s.at !== "string" || (this.now!.lead && i !== n) || !elementAt(s.at)?.contains(target)) return;
        // The click does its own work first, which may change what is there.
        setTimeout(() => { if (this.now?.steps[i] === s) { this.ticked.add(i); this.draw(); } });
      });
    }, true);
    addEventListener("resize", () => this.place());
  }
  get shown(): Card | null { return this.now; }
  private get next(): number { const { now } = this; return now ? now.steps.findIndex((_, i) => !this.ticked.has(i)) : -1; }

  open(card: Card): void {
    if (this.now === card) return;
    this.now = card;
    this.ticked = new Set();
    this.draw();
    // The marks first, so the card lies over them.
    for (const el of [this.marks, this.card]) if (!el.matches(":popover-open")) el.showPopover();
    this.place();
    clearInterval(this.clock);
    this.clock = window.setInterval(() => this.look(), 120);
    this.look();
    this.onchange();
  }
  close(): void {
    if (!this.now) return;
    if (this.now.lead) keep("yes");
    this.now = null;
    clearInterval(this.clock);
    for (const el of [this.marks, this.card]) if (el.matches(":popover-open")) el.hidePopover();
    this.onchange();
  }
  /** Asks a newcomer, up to three times, until the guide was closed or gone through to its end. */
  invite(card: Card): void {
    const times = Number(kept() ?? 0);
    if (!(times < 3)) return;
    keep(String(times + 1));
    this.card.replaceChildren(h("header", {}, h("h2", {}, "New here?")),
      h("p", {}, "Make your first animation. It takes about a minute, and Limber shows you where to click."),
      h("div", { class: "buttons" }, h("button", { class: "primary", onclick: () => this.open(card) }, "Show me"), h("button", { onclick: () => { keep("yes"); this.card.hidePopover(); } }, "Not now")),
      h("p", { class: "hint" }, "Later you find it under Help, at the top."));
    this.card.showPopover();
    this.place();
  }

  private draw(): void {
    const { now, next } = this;
    if (!now) return;
    const over = next < 0, all = now.steps.length;
    if (over && now.lead) keep("yes");
    const more = (text: string) => h("div", { class: "buttons" }, h("button", { class: "quiet-button", onclick: () => void openHelp(now.page) }, text));
    const step = (s: Step, i: number) => h("li", { class: this.ticked.has(i) ? "done" : "" }, h("button", { onclick: () => this.point(s) }, h("i", {}, this.ticked.has(i) ? "✓" : String(i + 1)), h("span", {}, ...bold(s.say))));
    const head = h("header", {}, h("h2", {}, now.title), now.lead && !over && h("small", {}, `${next + 1} of ${all}`), h("button", { class: "quiet-button", "aria-label": "Close", onclick: () => this.close() }, icon("close")));
    // A newcomer sees one step at a time, so the card stays small beside the character.
    if (now.lead) this.card.replaceChildren(head, over ? h("p", {}, "Done. That is how everything here works: choose, change, keep, export. Each panel has its own steps under ", h("b", {}, "How to"), ".") : h("ol", {}, step(now.steps[next]!, next)),
      over ? more("What next? Open the manual") : h("div", { class: "track", "aria-hidden": "true" }, ...now.steps.map((_, i) => h("span", { class: i < next ? "done" : "" }))));
    else this.card.replaceChildren(head, h("ol", {}, ...now.steps.map(step)), now.good ? h("p", { class: "good" }, ...bold(now.good)) : "", more("Read more in the manual"));
    this.card.setAttribute("aria-live", now.lead ? "polite" : "off");
  }
  /** Brings the place of a step into sight and lets its number jump. */
  private point(step: Step): void {
    if (typeof step.at === "string") elementAt(step.at)?.scrollIntoView({ block: "nearest" });
    this.look();
    const mark = this.marks.querySelector<HTMLElement>(`[data-n="${this.now!.steps.indexOf(step) + 1}"]`);
    mark?.animate([{ scale: 1 }, { scale: 1.9 }, { scale: 1 }], { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420, easing: "ease-out" });
  }
  private look(): void {
    const { now } = this;
    if (!now) return;
    const before = this.ticked.size;
    for (let i = 0; i < now.steps.length; i++) if (!this.ticked.has(i) && now.steps[i]!.done?.() && (!now.lead || i === this.next)) this.ticked.add(i);
    if (this.ticked.size !== before) this.draw();
    const { next } = this;
    const used = new Map<string, number>();
    this.marks.replaceChildren(...now.steps.flatMap((s, i) => {
      const r = this.ticked.has(i) || (now.lead && i !== next) ? null : rectOf(s.at);
      if (!r) return [];
      const at = `${Math.round(r.left)} ${Math.round(r.top)}`, beside = used.get(at) ?? 0;
      used.set(at, beside + 1);
      // On the middle of a button's edge, so the number cannot be taken for the button beside it.
      const small = r.width > 1 && r.width < 200, x = small ? r.left + r.width / 2 - 12 : r.left - 9;
      const y = !small ? r.top - 9 : r.top > 40 ? r.top - 17 : r.bottom - 7;
      return [h("i", { "data-n": i + 1, class: now.lead ? "next" : "", style: `left:${Math.max(2, Math.min(x + beside * 27, innerWidth - 26))}px;top:${Math.max(2, Math.min(y, innerHeight - 26))}px` }, String(i + 1))];
    }));
  }
  private place(): void {
    if (!this.card.matches(":popover-open")) return;
    const r = this.stage.getBoundingClientRect(), sign = this.stage.querySelector(".mask-sign")?.getBoundingClientRect();
    this.card.style.left = `${r.left + 14}px`;
    this.card.style.top = `${Math.min((sign?.height ? sign.bottom : r.top + 38) + 8, innerHeight - this.card.offsetHeight - 8)}px`;
  }
}

/** The way through a first animation, with what is already on the stage. */
export function firstSteps(studio: Studio, view: Viewport): Card {
  // Heard at once, because a quick hand has stopped it again before the card looks.
  let played = studio.playing, again = false;
  studio.on("play", () => { if (studio.playing) { played = true; again ||= edited(); } });
  const edited = () => Boolean(studio.layers[studio.layer]?.rot.size);
  const hand = () => studio.body.find("hand_l");
  const onHand = (up = 0) => (): DOMRect | null => {
    const p = view.placeOf(hand());
    return p && new DOMRect(p.x + 4 + (up && 26), p.y + 4 - up, 1, 1);
  };
  const saved = studio.saved.length, { files } = exported;
  return { title: "Your first animation", lead: true, page: "first-animation", steps: [
    { say: "Press **Play**. Press it again to stop.", at: ".bar .play", done: () => played && !studio.playing },
    { say: "Choose **Move**.", at: ".tools button :: Move", done: () => view.moves },
    { say: "Click the circle on the hand.", at: onHand(), done: () => studio.selected >= 0 && [hand(), studio.body.find("hand_r")].includes(studio.selected) },
    { say: "Drag the **green arrow** up. The arm follows.", at: onHand(44), done: edited },
    { say: "Press **Play** and look at it.", at: ".bar .play", done: () => again || studio.playing },
    { say: "Press **Save** and give it a name.", at: ".top button :: Save", done: () => studio.saved.length > saved },
    { say: "Press **Export**, choose where it is going, then press **Export file**.", at: ".top button :: Export", done: () => exported.files > files },
  ] };
}

/** Beside the first key in sight. Without a key there is nothing to point at. */
const firstKey = (): DOMRect | null => {
  const sheet = elementAt(".sheet-holder[data-key]"), [x, y] = sheet?.dataset.key?.split(",").map(Number) ?? [];
  const r = sheet?.getBoundingClientRect();
  return r && x !== undefined && y !== undefined ? new DOMRect(r.left + x + 12, r.top + y + 8, 1, 1) : null;
};
const SHEET = ".sheet-holder@210,14", BODY = ".stage .marks@58%,30%";
/** What is behind "How to", by panel, tool, tab of the library and view of the timeline. */
export const CARDS: Readonly<Record<string, Card>> = {
  "Library": { title: "Use a ready animation", page: "library", steps: [
    { say: "Type what you look for, such as walk or sword.", at: ".library input[type=search]" },
    { say: "Point at a name to see it move. Nothing changes yet.", at: ".library .rows .row", done: () => Boolean(document.querySelector(".library .rows .row:hover")) },
    { say: "Click it, and your character does it.", at: ".library .rows li:nth-child(2) .row" },
  ], good: "Every animation fits every character that has a skeleton." },
  "My animations": { title: "Your own animations", page: "library#my-animations", steps: [
    { say: "**Save** keeps what is on the stage here.", at: ".top button :: Save" },
    { say: "**Import animations** brings in FBX, GLB, BVH or VRMA files, or a ZIP.", at: ".library .button :: Import" },
    { say: "Click a name to work on it again.", at: ".library .rows .row" },
  ], good: "They stay on this computer. **Project** saves all of them to one file, for a backup." },
  "Poses": { title: "Keep a pose and use it again", page: "library#poses", steps: [
    { say: "Pose the character on the stage." , at: ".rail button :: Pose" },
    { say: "Choose what to keep: the whole body, or one hand.", at: ".library .cast-panel select" },
    { say: "Press **Keep this pose** and give it a name.", at: ".library button :: Keep this pose" },
    { say: "On another frame or character, click the pose." , at: ".library .cast-panel .tile" },
  ] },
  "Characters": { title: "Bring in your character", page: "rigged-character", steps: [
    { say: "It has a skeleton, such as from Mixamo or Blender: **Rigged character**.", at: ".library label :: Rigged" },
    { say: "It has none: **Unrigged model**. Limber makes a skeleton, and you check it.", at: ".library label :: Unrigged" },
    { say: "Click a picture to change to that character.", at: ".library .tile" },
  ], good: "You can also drop a file, a folder or a ZIP anywhere on the window." },
  "joints": { title: "Pick joints", page: "screen#joints", steps: [
    { say: "Click a dot to pick a joint. Hold Shift to pick several.", at: ".body-map" },
    { say: "Click a part to pick all its joints.", at: ".parts .row" },
    { say: "**Only** protects the rest of the body: your changes reach this part alone.", at: ".parts button :: Only" },
  ], good: "A yellow sign on the stage tells you when only one part changes. Its × ends that." },
  "keys": { title: "Work with keys", page: "timeline", steps: [
    { say: "Click the numbers to go to a frame.", at: SHEET },
    { say: "Pick a joint on the stage and turn it. A mark appears below: a **key**.", at: BODY },
    { say: "Drag a key to make it happen earlier or later.", at: firstKey },
    { say: "**Key joint** holds a pose on this frame. **Delete key** takes it away.", at: ".bar button :: Key joint" },
  ], good: "Limber fills in what lies between two keys. Right-click the timeline to copy, or to add a sound." },
  "curves": { title: "Read the curves", page: "timeline#curves", steps: [
    { say: "Pick a joint on the stage.", at: BODY },
    { say: "Drag a dot up or down to turn the joint more or less on that frame.", at: SHEET },
  ], good: "A smooth line is a smooth movement. A sharp corner is a jerk." },
  "strips": { title: "Put animations one after another", page: "timeline#strips", steps: [
    { say: "Press **Add animation** and choose one.", at: ".bar button :: Add animation" },
    { say: "Drag a strip to move it. Where two overlap, one blends into the next.", at: SHEET },
    { say: "Drag the end of a strip to cut it shorter." },
  ] },
  "Pose": { title: "Pose by hand", page: "posing", steps: [
    { say: "Stop the animation and go to a frame.", at: SHEET },
    { say: "**Turn** is for single joints. **Move** drags a hand or foot, and the limb follows.", at: ".tools button :: Turn" },
    { say: "Click a circle on the body, then drag a ring or an arrow.", at: BODY },
    { say: "Go to another frame and pose again. Limber fills in what is between.", at: SHEET },
  ], good: "**Copy pose** and **Paste flipped** turn a step with the left foot into one with the right." },
  "Face": { title: "Give it an expression", page: "faces", steps: [
    { say: "Press **Look at the face** to come close.", at: ".tool-body button :: Look at the face" },
    { say: "Go to a frame.", at: SHEET },
    { say: "Set **How strong**, then press an expression.", at: ".tool-body label :: How strong" },
    { say: "Go to where it should end, and press **Neutral**.", at: ".tool-body button :: Neutral" },
  ], good: "This works for characters whose face can move. The sample with a face is there to try it." },
  "Video": { title: "Turn a film into an animation", page: "video", steps: [
    { say: "Choose a film. Best: one person, the whole body in sight, a camera that stands still.", at: ".tool-body label :: Choose a video" },
    { say: "Set where the part you want begins and ends.", at: ".tool-body .clip, .tool-body video" },
    { say: "Press **Read the movement** and wait.", at: ".tool-body button :: Read the movement" },
    { say: "Look at it, then press **Keep the movement**.", at: ".tool-body button :: Keep the movement" },
  ], good: "The film stays on your computer. Red places on the timeline are guesses: check them first." },
  "Between": { title: "Make poses between two keys", page: "timeline#in-between-tools", steps: [
    { say: "Go to a frame between two keys.", at: SHEET },
    { say: "Drag **Breakdown** toward the pose before or the pose after.", at: ".tool-body label :: Breakdown" },
    { say: "Let picked joints follow a little **Later**. That makes hands and heads look alive.", at: ".tool-body button :: Later" },
  ], good: "An animation has a pose on every frame? **Turn into keys** leaves only a few, which you can change by hand." },
  "Shape": { title: "Change the speed and mood", page: "reshape", steps: [
    { say: "Press a mood, such as **Tired** or **Proud**.", at: ".tool-body button :: Tired" },
    { say: "Change it with the sliders.", at: ".tool-body label :: Arms" },
    { say: "Press **Keep the changes**.", at: ".tool-body button :: Keep the" },
  ], good: "**Goes** makes a walk go sideways or backward." },
  "Weight": { title: "Make it feel real", page: "reshape#weight", steps: [
    { say: "Make the body heavier or lighter.", at: ".tool-body label :: Body weight" },
    { say: "Tick **Stop planted feet from sliding** if the feet skate.", at: ".tool-body label :: Stop planted" },
    { say: "Press **Keep the changes**.", at: ".tool-body button :: Keep the" },
  ], good: "**Keep it on the spot** is what most games want: the game moves the character itself." },
  "Join": { title: "Play several as one", page: "reshape#join", steps: [
    { say: "Press **Add what is on the stage**.", at: ".tool-body button :: Add what" },
    { say: "Add the next ones from the library.", at: ".tool-body label :: Add from" },
    { say: "Press **Keep the joined animation**.", at: ".tool-body button :: Keep the" },
  ], good: "More frames of blending make a softer change from one to the next." },
  "Fall": { title: "Let it fall", page: "tools#fall", steps: [
    { say: "Drag on the round picture: where does the push come from?", at: ".tool-body .dial" },
    { say: "Set how hard the push is.", at: ".tool-body label :: Push" },
    { say: "Press **Make it fall**, and look.", at: ".tool-body button :: Make it" },
    { say: "Press **Keep the fall**.", at: ".tool-body button :: Keep the" },
  ], good: "**Holds its pose** at 0 is a faint. Higher is a stumble with stiff limbs." },
  "Hold": { title: "Put something in the hand", page: "tools#hold", steps: [
    { say: "Choose the hand.", at: ".tool-body button :: Right hand" },
    { say: "Choose a thing, or import your own.", at: ".tool-body label :: Holds" },
    { say: "Set how far the fingers close, and adjust the grip.", at: ".tool-body label :: Closed" },
    { say: "Press **Keep the grip**.", at: ".tool-body button :: Keep the" },
  ], good: "What is held goes into the exported file." },
  "Direct": { title: "Steer it yourself", page: "tools#direct", steps: [
    { say: "Press **Take control**.", at: ".tool-body button :: Take control" },
    { say: "Press **R** to record. Steer with W, A, S and D, and hold Shift to run.", at: ".tool-body button :: Record" },
    { say: "Press **R** again. Your take is in the list: click it to use it." },
  ], good: "The keys 1 to 5 jump, roll, punch, swing and reach." },
  "Surface": { title: "Change how it looks", page: "surface", steps: [
    { say: "Choose the part, such as skin, hair or clothes.", at: ".tool-body label :: Surface" },
    { say: "Click the color and choose another one.", at: ".tool-body input[type=color]" },
    { say: "Set how it shines.", at: ".tool-body label :: Rough" },
  ], good: "Changes stay with the character and go into exported files." },
  "Animals": { title: "Bring in an animal", page: "tools#animals", steps: [
    { say: "Choose an animal.", at: ".tool-body label :: Animal" },
    { say: "Press the button to put it on the stage.", at: ".tool-body button :: Bring in" },
    { say: "Choose how it goes, such as walk, trot or gallop.", at: ".tool-body button :: Trot" },
    { say: "Press **Keep this gait**.", at: ".tool-body button :: Keep this" },
  ], good: "You have your own animal? Bring it in under **Characters** in the library." },
  "Sprites": { title: "Draw a sheet for a 2D game", page: "tools#sprites", steps: [
    { say: "Choose from how many sides it is drawn.", at: ".tool-body label :: Directions" },
    { say: "Choose the size of each picture.", at: ".tool-body label :: Size" },
    { say: "Press **Draw the sheet**, then save it.", at: ".tool-body button :: Draw" },
  ] },
  "Story": { title: "Build a scene and take its picture", page: "tools#story", steps: [
    { say: "**Leave a copy here** keeps the character in the scene, so you can bring in the next one.", at: ".tool-body button :: Leave" },
    { say: "Add crates, trees, walls and more.", at: ".tool-body select[aria-label='Add a set piece']" },
    { say: "Choose the camera.", at: ".tool-body label :: Shows" },
    { say: "Press **Take the picture**. It goes on the storyboard.", at: ".tool-body button :: Take the picture" },
  ], good: "Click a picture on the storyboard to bring its scene back." },
  "Comic": { title: "Make a comic page", page: "tools#comic", steps: [
    { say: "Take a few pictures in **Story** first.", at: ".rail button :: Story" },
    { say: "Choose the paper and the panels.", at: ".tool-body label :: Paper" },
    { say: "Click a panel on the page, then a picture.", at: ".stage .page@50%,20%" },
    { say: "Add a balloon, type its text and drag it into place.", at: ".tool-body button :: Speech" },
  ] },
};
