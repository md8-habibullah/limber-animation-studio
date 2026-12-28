import { type Ending, helloWord, listen, type News, pack, PORTS, proofOf, type StageNote } from "../../bridge/wire";
import { type CommandName, infoOf, NAMES } from "../commands/list";
import type { Piece } from "../core/bundle";
import { packProject, unpackProject } from "../core/project";
import type { Change } from "../core/store";
import { TABLES } from "../core/tables";
import { desktop } from "./computer";
import type { Desk, Room } from "./desk";
import { openStage, stageFile } from "./give";

/*
 * The page's end of the line to the program that AI apps start. It takes work one piece at a time,
 * does it through the desk like any button, and keeps what is saved here the same as everywhere else
 * on this computer.
 */

const NOTE = "limber-ai";
/** For a browser that blocks its storage. It lasts until the page closes. */
let unkept: Note | null = null;
const noted = (): Note | null => { try { return JSON.parse(localStorage.getItem(NOTE) ?? "null") as Note | null ?? unkept; } catch { return unkept; } };
const keepNote = (what: Note | null) => { unkept = what; try { if (what) localStorage.setItem(NOTE, JSON.stringify(what)); else localStorage.removeItem(NOTE); } catch { /* It is asked for again the next time. */ } };
interface Note { readonly key: string; readonly port: number }
type Run = Extract<News, { type: "run" }>;
type Hello = Extract<News, { type: "hello" }>;
export interface Done { readonly by: string; readonly title: string; readonly at: number; readonly failed: boolean }

const keyOf = (c: { table: string; id: string }) => `${c.table}/${c.id}`;
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** The hidden app gets a word from the program that started it. */
const hiddenWord = /^#hidden=(\w+)$/.exec(location.hash)?.[1] ?? null;
export const isHidden = hiddenWord !== null;
export const fromAi = location.hash === "#from-ai";
/** Whether the program itself serves this page. */
const served = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname) && (PORTS as readonly number[]).includes(Number(location.port));

export class Bridge {
  state: "off" | "looking" | "on" = "off";
  apps: readonly string[] = [];
  folders: readonly string[] = [];
  program: string | null = null;
  /** What an AI does right now. */
  now: { readonly by: string; readonly title: string; done: number; text: string; readonly stop: () => void } | null = null;
  /** What was made while Limber was closed, and nobody has seen yet. */
  offer: StageNote | null = null;
  readonly log: Done[] = [];
  private readonly told = new Set<() => void>();

  private readonly page = crypto.randomUUID();
  private base = "";
  private key = "";
  private line: AbortController | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly stops = new Map<string, AbortController>();
  /** Kept things on their way to the program. */
  private readonly sending = new Set<Promise<void>>();

  constructor(private readonly desk: Desk, private readonly room: Room) {
    const { store } = room.studio;
    store.onchange = (c) => {
      if (this.state !== "on") return;
      const sent = this.push(c).catch(() => {}).finally(() => this.sending.delete(sent));
      this.sending.add(sent);
    };
    const here = () => { if (this.state === "on" && !document.hidden) void this.ask(`here?page=${this.page}`, { method: "POST" }).catch(() => {}); };
    addEventListener("focus", here);
    document.addEventListener("visibilitychange", here);
  }

  /** Calls `fn` whenever something here changes. Gives back what ends that. */
  listen(fn: () => void): () => void { this.told.add(fn); return () => this.told.delete(fn); }
  private tell(): void { for (const fn of this.told) fn(); }

  /** Goes on with a connection from before. The page that the program serves needs no asking. */
  begin(): void {
    if (fromAi) history.replaceState(null, "", location.pathname + location.search);
    if (served || desktop || noted()) void this.stay();
  }
  /** A person pressed Connect. */
  async connect(): Promise<void> {
    if (this.state !== "off") return;
    if (desktop) { void this.stay(); return; }
    const port = await this.find();
    if (port === null) throw new Error("No AI app has started Limber's program yet. Follow the steps for your AI app, start it, and press Connect again.");
    if (!served) {
      const key = await this.askToAllow(port);
      if (!key) return;
      keepNote({ key, port });
    }
    void this.stay();
  }
  disconnect(): void {
    keepNote(null);
    this.now?.stop();
    this.line?.abort();
    this.line = null;
    this.to("off");
  }
  private to(state: Bridge["state"]): void {
    this.state = state;
    if (state !== "on") this.apps = [];
    this.tell();
  }

  /** The port where a program of Limber answers, or null. With a key, only the one that knows this key will do. */
  private async find(first?: number, key?: string): Promise<number | null> {
    if (served) return Number(location.port);
    let stranger = false;
    const tries = [...new Set([...(first ? [first] : []), ...PORTS])].map(async (port) => {
      const nonce = crypto.randomUUID();
      const said = await fetch(`http://127.0.0.1:${port}/limber/hello?nonce=${nonce}`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.json()) as { limber?: number; proof?: string };
      if (!said.limber) throw new Error("Someone else.");
      if (key && said.proof !== await proofOf(key, helloWord(port, nonce))) { stranger = true; throw new Error("Another Limber."); }
      return port;
    });
    return Promise.any(tries).catch(() => { if (stranger) throw new Turned("Limber's program was set up anew, so it no longer knows this page. Press AI and connect again."); return null; });
  }
  /** Shows the program's own page, where the person allows this website. It answers with a key. */
  private askToAllow(port: number): Promise<string | null> {
    const from = `http://127.0.0.1:${port}`;
    const box = open(`${from}/limber/allow?site=${encodeURIComponent(location.origin)}`, "limber-allow", "popup,width=480,height=380");
    if (!box) throw new Error("The browser held back the window that asks for your permission. Allow windows from this page, and press Connect again.");
    return new Promise((ok) => {
      const end = (key: string | null) => { removeEventListener("message", heard); clearInterval(look); ok(key); };
      const heard = (e: MessageEvent) => { if (e.origin === from && e.source === box && (e.data as { limber?: string } | null)?.limber === "key") end(String((e.data as { key: unknown }).key)); };
      // A closed window means no. The answer may still be on its way for a moment.
      const look = setInterval(() => { if (box.closed) { clearInterval(look); setTimeout(() => end(null), 500); } }, 400);
      addEventListener("message", heard);
    });
  }

  private ask(path: string, set: RequestInit = {}): Promise<Response> {
    return fetch(`${this.base}/limber/${path}`, { ...set, headers: { authorization: `Bearer ${this.key}` } });
  }
  /** Stays connected until the person ends it, and comes back by itself when the program starts again. */
  private async stay(): Promise<void> {
    const line = this.line = new AbortController();
    this.to("looking");
    for (let pause = 1000; !line.signal.aborted; pause = Math.min(pause * 1.6, 15_000)) {
      try {
        if (await this.once(line.signal)) pause = 600;
      } catch (error) {
        if (error instanceof Turned) { this.disconnect(); this.room.studio.say(error.message, true); return; }
      }
      if (line.signal.aborted) return;
      this.to("looking");
      await wait(pause);
    }
  }
  /** One connection, from beginning to end. */
  private async once(signal: AbortSignal): Promise<boolean> {
    const note = served ? null : desktop ? { key: desktop.about.key, port: PORTS[0] } : noted();
    const port = await this.find(note?.port, note?.key);
    if (port === null || (!served && !note)) return false;
    this.base = served ? "" : `http://127.0.0.1:${port}`;
    this.key = note?.key ?? ((await (await fetch("/limber/key", { method: "POST" })).json()) as { key: string }).key;
    const events = await this.ask(`events?page=${this.page}${hiddenWord ? `&hidden=${hiddenWord}` : ""}`, { signal });
    if (!events.ok || !events.body) return false;
    try { await listen(events.body, (news) => this.hear(news)); } catch { /* The program ended. */ }
    for (const stop of this.stops.values()) stop.abort();
    return true;
  }

  private hear(news: News): void {
    switch (news.type) {
      case "hello":
        this.apps = news.apps;
        this.folders = news.folders;
        this.program = news.program;
        this.to("on");
        // Work waits until everything that is kept elsewhere is here too.
        this.queue = this.queue.then(() => this.settle(news)).catch((e: unknown) => console.warn(e));
        return;
      case "apps": this.apps = news.apps; this.tell(); return;
      case "run": void this.take(news); return;
      case "stop": this.stops.get(news.id)?.abort(); return;
      case "shelf": this.queue = this.queue.then(async () => { if (await this.pull([{ ...news.mark } as Change])) await this.show(); }).catch(() => {}); return;
      case "bye": if (isHidden) this.line?.abort();
    }
  }

  // What is kept ----------------------------------------------------------------------------------
  /** Makes what is kept here and in the program's folder the same. Nothing of a person's is ever deleted by this. */
  private async settle({ shelf, stage }: Hello): Promise<void> {
    const { studio } = this.room;
    const mine = new Map((await studio.store.changes()).map((c) => [keyOf(c), c]));
    const there = new Map(shelf.map((m) => [keyOf(m), m]));
    const came = await this.pull(shelf.filter((m) => (TABLES as readonly string[]).includes(m.table) && m.at > (mine.get(keyOf(m))?.at ?? -1)) as Change[]);
    for (const c of mine.values()) if (c.at > (there.get(keyOf(c))?.at ?? -1)) await this.push(c);
    if (came) await this.show();
    if (!stage) return;
    if (isHidden || fromAi && !this.opened) {
      this.opened = true;
      await this.openStage(isHidden ? null : stage.unseen);
    } else if (stage.unseen && !isHidden) { this.offer = stage; this.tell(); }
  }
  private opened = false;
  private async openStage(by: string | null): Promise<void> {
    const { studio, hands } = this.room;
    const row = await this.ask("stage");
    if (row.ok) await openStage(studio, hands, new Uint8Array(await row.arrayBuffer()), by);
    // The hidden app goes on where it was, so this is no step anyone took.
    if (isHidden) studio.startAnew(); else await this.ask("seen", { method: "POST" });
  }
  /** The person answers whether to see what was made while Limber was closed. */
  async answerOffer(yes: boolean): Promise<void> {
    const { offer } = this;
    this.offer = null;
    this.tell();
    if (yes && offer) await this.openStage(offer.unseen); else await this.ask("seen", { method: "POST" });
  }
  private async pull(changes: readonly Change[]): Promise<boolean> {
    const { store } = this.room.studio;
    let came = false;
    for (const c of changes) {
      if (c.gone) {
        // The hidden app follows. In a person's own browser only the person deletes.
        if (isHidden && await store.one(c.table, c.id)) { await store.take(c); came = true; }
        continue;
      }
      const row = await this.ask(`shelf?table=${c.table}&id=${encodeURIComponent(c.id)}`);
      if (!row.ok) continue;
      await store.take(c, unpackProject(new Uint8Array(await row.arrayBuffer())));
      came = true;
    }
    return came;
  }
  private async push(c: Change): Promise<void> {
    const where = `shelf?table=${c.table}&id=${encodeURIComponent(c.id)}&at=${c.at}&page=${this.page}`;
    if (c.gone) { await this.ask(where, { method: "DELETE" }); return; }
    const row = await this.room.studio.store.one(c.table, c.id);
    if (row) await this.ask(where, { method: "PUT", body: new Blob([(await packProject(row)) as BlobPart]) });
  }
  private async show(): Promise<void> {
    const { studio, board } = this.room;
    await studio.loadSaved();
    await board.load();
    studio.emit("cast", "pages");
  }

  // Work --------------------------------------------------------------------------------------------
  private async take(run: Run): Promise<void> {
    const post = (path: string, body: BodyInit) => this.ask(path, { method: "POST", body });
    // It is said at once that the page is awake. If nobody waits any more, nothing is done.
    if (!(await post("progress", JSON.stringify({ id: run.id, done: 0, text: "" }))).ok) return;
    const stop = new AbortController();
    this.stops.set(run.id, stop);
    this.queue = this.queue.then(async () => {
      const { name, by } = run;
      const title = (NAMES as readonly string[]).includes(name) ? infoOf(name as CommandName).title : name;
      let pressed = false;
      const now: NonNullable<Bridge["now"]> = this.now = { by, title, done: 0, text: "", stop: () => { pressed = true; stop.abort(); } };
      this.tell();
      const files = run.files.map((f, n): Piece => {
        let got: Promise<Blob> | null = null;
        return { path: f.path, size: f.size, open: () => got ??= this.ask(`file?run=${run.id}&n=${n}`, { signal: stop.signal }).then(async (r) => {
          if (!r.ok) throw new Error(`${f.path} could not be read.`);
          // Asking for a blob right away fails for files over some 10 MB in browsers that run hidden.
          return new Blob([await r.arrayBuffer()]);
        }) };
      });
      let told = 0;
      const progress = (done: number, text: string) => {
        now.done = done;
        now.text = text;
        this.tell();
        if (performance.now() - told < 400) return;
        told = performance.now();
        void post("progress", JSON.stringify({ id: run.id, done, text })).catch(() => {});
      };
      let ending: Ending;
      let parts: readonly Blob[] = [];
      try {
        const { text, pictures = [], files: made = [] } = await this.desk.run(name, run.settings, { by, files, signal: stop.signal, progress });
        ending = { text, pictures: pictures.length, files: made.map((f) => f.name) };
        parts = [...pictures, ...made.map((f) => f.data)];
      } catch (error) {
        const text = pressed ? "The user pressed Stop in Limber. Ask them before you go on." : stop.signal.aborted ? "It was stopped." : error instanceof Error ? error.message : String(error);
        if (!(error instanceof Error) || error instanceof TypeError || error instanceof RangeError) console.error(error);
        ending = { text, failed: true, pictures: 0, files: [] };
      }
      this.stops.delete(run.id);
      this.now = null;
      this.log.unshift({ by, title, at: Date.now(), failed: Boolean(ending.failed) });
      this.log.length = Math.min(this.log.length, 30);
      this.tell();
      await post(`answer?run=${run.id}`, pack(ending, parts));
      try { if (!ending.failed && infoOf(name as CommandName).effect !== "looks") await this.keepStage(by); } finally {
        await Promise.all(this.sending);
        // Until this is said, the program does not close the hidden app.
        await post(`settled?page=${this.page}`, "");
      }
    }).catch((e: unknown) => console.warn(e));
  }
  /** Leaves the stage where the next page finds it, should this one be closed. */
  private async keepStage(by: string): Promise<void> {
    const { studio } = this.room;
    await this.ask(`stage?what=${encodeURIComponent(studio.motion.name)}&unseen=${encodeURIComponent(isHidden ? by : "")}`, { method: "PUT", body: await stageFile(studio) });
  }
}
/** The program is there, but does not know this page. */
class Turned extends Error {}
