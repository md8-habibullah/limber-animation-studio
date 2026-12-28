import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Engine } from "./engine";
import { Home } from "./home";
import { pageFile, rules } from "./pages";
import type { Shelf } from "./shelf";
import { DESKTOP, type Ending, helloWord, type Mark, type News, SPEAKS, type StageNote, unpack } from "./wire";

/*
 * The meeting point on this computer. Pages with Limber open connect here and wait for work, and the
 * programs that AI apps start bring it. Nothing here can be reached from another computer.
 *
 * Who may do what:
 *   - A page needs the key of its own website. A person allows a website once, on a page served here.
 *   - A program needs the key made of this installation's secret, which only this user can read.
 */

export interface Job {
  readonly name: string;
  readonly settings: unknown;
  /** The AI app that asks. */
  readonly by: string;
  readonly files: readonly { readonly path: string; readonly at: string; readonly size: number }[];
  readonly signal?: AbortSignal | undefined;
  readonly progress?: ((done: number, text: string) => void) | undefined;
}
export interface Result { readonly text: string; readonly failed: boolean; readonly pictures: readonly Uint8Array[]; readonly files: readonly { readonly name: string; readonly data: Uint8Array }[] }
/** Whatever takes work: the hub itself, or a program that passes it on to the hub. */
export interface Runner { run(job: Job): Promise<Result>; /** Shows the open app to the person. */ show(): Promise<string>; close(): Promise<void> }

interface Guest { readonly id: string; readonly hidden: boolean; readonly origin: string; used: number; /** What it made is still on its way to the shelf. */ storing: boolean; send(news: News): void; end(): void }
interface Running { readonly id: string; readonly job: Job; readonly guest: Guest; begun: boolean; end(result: Result): void; fail(error: Error): void }

export interface HubSet {
  readonly home: Home;
  readonly shelf: Shelf;
  readonly engine: Engine;
  /** The folder with the built app, or null when there is none to serve. */
  readonly app: string | null;
  readonly version: string;
  readonly folders: readonly string[];
  /** The path of this program. */
  readonly program: string;
  /** Answers AI apps that connect to an address. */
  readonly mcp?: (request: Request) => Promise<Response>;
  /** Milliseconds one question waits for the hidden app to start. */
  readonly patience?: number;
  readonly say: (text: string) => void;
}

/** The website this project is published on. */
export const SITE = "https://md8-habibullah.github.io";
const DEVELOPING = ["http://127.0.0.1:5190", "http://localhost:5190"];
const MOST_BYTES = 1024 ** 3;
/** What the key of a page is made of. */
export const pageWord = (origin: string): string => `page ${origin}`;

class Refused extends Error { constructor(readonly status: number, message: string) { super(message); } }
/** The app went away in the middle of something. */
const LEFT = "Limber was closed or loaded again while it worked on this, so it may not be finished. Call get_state to see how things are.";

export class Hub implements Runner {
  private readonly server: Server;
  private readonly guests = new Set<Guest>();
  private readonly programs = new Map<object, string>();
  private queue: Promise<unknown> = Promise.resolve();
  private now: Running | null = null;
  /** When the last page left. One that is only loaded again comes back in a moment. */
  private left = 0;
  private arrival: (() => void)[] = [];
  private closing = false;
  /** Since when the hidden app is starting, or 0. */
  private starting = 0;
  port = 0;

  constructor(private readonly set: HubSet) {
    this.server = createServer((q, a) => void this.answer(q, a));
    this.server.keepAliveTimeout = 65_000;
    this.server.requestTimeout = 0;
    set.engine.onquit = () => { this.starting = 0; for (const g of [...this.guests]) if (g.hidden) this.part(g); };
  }

  /** Begins to listen, or says that the port is taken. */
  listen(port: number): Promise<boolean> {
    return new Promise((ok, fail) => {
      const taken = (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" || error.code === "EACCES" ? ok(false) : fail(error));
      this.server.once("error", taken);
      this.server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
        this.server.off("error", taken);
        this.server.on("error", (e) => this.set.say(`The connection had a problem: ${e.message}`));
        this.port = port;
        // Another program may have kept the shelf until now.
        this.set.shelf.load();
        ok(true);
      });
    });
  }
  get address(): string { return `http://127.0.0.1:${this.port}`; }

  /** Says that an AI app is there. Gives back what says that it left. */
  join(name: string): () => void {
    const me = {};
    this.programs.set(me, name);
    this.tellApps();
    return () => { this.programs.delete(me); this.tellApps(); };
  }
  private get apps(): string[] { return [...new Set(this.programs.values())]; }
  private tellApps(): void { for (const g of this.guests) g.send({ type: "apps", apps: this.apps }); }

  // Work ----------------------------------------------------------------------------------------
  /** One thing at a time, in the order it was asked for. */
  run(job: Job): Promise<Result> {
    const turn = this.queue.then(() => this.runNow(job));
    this.queue = turn.catch(() => {});
    return turn;
  }
  private async runNow(job: Job): Promise<Result> {
    for (let tries = 0; ; tries++) {
      job.signal?.throwIfAborted();
      const guest = await this.someone(job);
      job.signal?.throwIfAborted();
      try { return await this.hand(job, guest); } catch (error) {
        // A tab the browser has put to sleep does not even begin. Someone else does it then.
        if (!(error instanceof Asleep) || tries > 1) throw error;
        this.part(guest);
      }
    }
  }
  /** Ends the connection to a page. It gets no more work from that moment on. */
  private part(guest: Guest): void { this.guests.delete(guest); guest.end(); }
  /** The page the person used last, or else the hidden app. */
  private async someone(job: Job): Promise<Guest> {
    const open = () => [...this.guests].filter((g) => !g.hidden).sort((a, b) => b.used - a.used)[0];
    if (!open() && Date.now() - this.left < 4000) await this.wait(() => Boolean(open()), 4000);
    const page = open();
    if (page) return page;
    const hidden = () => [...this.guests].find((g) => g.hidden);
    if (!hidden()) {
      if (!this.set.app) throw new Error("Limber is not open, and this program came without a copy of it to run hidden. Ask the user to open Limber and to connect it with its AI button.");
      job.progress?.(0, "Starting Limber, hidden");
      await this.set.engine.start(this.address);
      this.starting ||= Date.now();
      const patience = this.set.patience ?? 90_000;
      if (!await this.wait(() => Boolean(hidden() ?? open()), patience)) {
        // A slow computer needs longer than one question can wait. The start goes on, and the next question finds it further.
        if (this.starting && Date.now() - this.starting < patience * 2.5) throw new Error("Limber is still starting, hidden. This computer needs longer for it, and it goes on by itself. Ask for the same again now.");
        await this.set.engine.stop();
        throw new Error("Limber could not start hidden. Ask the user to open Limber and to connect it with its AI button.");
      }
      this.starting = 0;
    }
    return open() ?? hidden()!;
  }
  /** Waits until something is so, looking again whenever a page connects. */
  private wait(test: () => boolean, most: number): Promise<boolean> {
    return new Promise((ok) => {
      if (test()) { ok(true); return; }
      const look = () => { if (test()) { clearTimeout(timer); ok(true); } else this.arrival.push(look); };
      const timer = setTimeout(() => { this.arrival = this.arrival.filter((f) => f !== look); ok(test()); }, most);
      this.arrival.push(look);
    });
  }
  private hand(job: Job, guest: Guest): Promise<Result> {
    const { engine } = this.set;
    engine.busy(true);
    return new Promise<Result>((ok, fail) => {
      const id = randomUUID();
      const asleep = setTimeout(() => { if (!running.begun) running.fail(new Asleep()); }, 8000);
      let late: NodeJS.Timeout | undefined;
      const stop = () => {
        guest.send({ type: "stop", id });
        // Most work stops at once. What cannot be stopped is left to end by itself, and nobody waits for it.
        late = setTimeout(() => running.fail(new Error("It was stopped.")), 10_000).unref();
      };
      let ended = false;
      const over = () => { if (ended) return; ended = true; clearTimeout(asleep); clearTimeout(late); job.signal?.removeEventListener("abort", stop); if (this.now === running) this.now = null; engine.busy(false); if (this.guests.size > 1) this.dismiss(); };
      const running: Running = { id, job, guest, begun: false, end: (r) => { over(); ok(r); }, fail: (e) => { over(); fail(e); } };
      this.now = running;
      job.signal?.addEventListener("abort", stop, { once: true });
      guest.send({ type: "run", id, name: job.name, settings: job.settings, by: job.by, files: job.files.map(({ path, size }) => ({ path, size })) });
    });
  }
  /** Lets the hidden app go once a person has Limber open. */
  private dismiss(): void {
    if (this.now?.guest.hidden || ![...this.guests].some((g) => !g.hidden)) return;
    for (const g of this.guests) if (g.hidden) void this.sendAway(g);
  }
  /** Ends the hidden app, but not before all it made is stored. */
  private async sendAway(guest: Guest): Promise<void> {
    await this.wait(() => !guest.storing || !this.guests.has(guest), 4000);
    guest.send({ type: "bye" });
    await this.set.engine.stop();
  }
  async show(): Promise<string> {
    if ([...this.guests].some((g) => !g.hidden)) return "Limber is open already, and the user sees what you do there.";
    if (!this.set.app) return "This program came without a copy of the app. Ask the user to open Limber and to connect it with its AI button.";
    const address = `${this.address}/#from-ai`;
    // The person's page begins with what the hidden app has stored.
    await this.wait(() => ![...this.guests].some((g) => g.storing), 4000);
    this.set.engine.showPerson(address);
    if (await this.wait(() => [...this.guests].some((g) => !g.hidden), 25_000)) return "Limber is open in the user's browser now, with everything you made. They see each change you make, and can undo it.";
    return `The user's browser was asked to open Limber, but it has not connected yet. If nothing opened, give the user this address: ${address}`;
  }

  // Answers ---------------------------------------------------------------------------------------
  private get own(): readonly string[] { return [`http://127.0.0.1:${this.port}`, `http://localhost:${this.port}`]; }
  private knows(origin: string): boolean { return this.own.includes(origin) || origin === SITE || origin === DESKTOP || DEVELOPING.includes(origin) || (this.set.home.settings.sites ?? []).includes(origin); }
  private pageKey(origin: string): string { return this.set.home.key(pageWord(origin)); }

  private async answer(q: IncomingMessage, a: ServerResponse): Promise<void> {
    try {
      // A website can give its own name this computer's address. The name it asked for still gives it away.
      if (!this.own.some((o) => o.slice(7) === q.headers.host)) throw new Refused(403, "Wrong address.");
      const url = new URL(q.url ?? "/", this.address);
      a.setHeader("x-content-type-options", "nosniff");
      a.setHeader("referrer-policy", "no-referrer");
      if (url.pathname === "/mcp") return await this.byAddress(q, a);
      if (!url.pathname.startsWith("/limber/")) return await this.serve(q, a, url.pathname);
      a.setHeader("cache-control", "no-store");
      const { origin } = q.headers;
      if (origin !== undefined && !this.knows(origin)) throw new Refused(403, "This website is not one Limber knows.");
      if (origin && !this.own.includes(origin)) {
        a.setHeader("access-control-allow-origin", origin);
        a.setHeader("vary", "origin");
      }
      if (q.method === "OPTIONS") {
        a.setHeader("access-control-allow-headers", "authorization, content-type");
        a.setHeader("access-control-allow-methods", "GET, POST, PUT, DELETE");
        a.setHeader("access-control-allow-private-network", "true");
        a.setHeader("access-control-max-age", "600");
        a.writeHead(204).end();
        return;
      }
      await this.route(q, a, url, origin ?? `http://${q.headers.host}`);
    } catch (error) {
      if (!(error instanceof Refused)) this.set.say(`Could not answer ${q.method} ${q.url?.split("?")[0]}: ${error instanceof Error ? error.message : String(error)}`);
      if (a.headersSent) { a.destroy(); return; }
      a.writeHead(error instanceof Refused ? error.status : 500, { "content-type": "application/json" }).end(JSON.stringify({ error: error instanceof Refused ? error.message : "Something went wrong here." }));
      q.resume();
    }
  }

  private async route(q: IncomingMessage, a: ServerResponse, url: URL, origin: string): Promise<void> {
    const { home, shelf } = this.set;
    const what = `${q.method} ${url.pathname.slice(8)}`;
    const json = (value: unknown, status = 200) => { a.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value)); };
    const ask = (name: string) => url.searchParams.get(name) ?? "";
    // Without a key ---------------------------------------------------------------------------
    if (what === "GET hello") {
      const nonce = ask("nonce").slice(0, 100);
      // Each side can check that the other knows its key, before it says anything that matters.
      // A hidden app that a program before this one started is told that nobody needs it any more.
      const hidden = ask("hidden");
      json({ limber: SPEAKS, version: this.set.version, ...(hidden && { yours: this.set.engine.owns(hidden) }), proof: home.proof(ask("as") === "program" ? home.key("program") : this.pageKey(origin), helloWord(this.port, nonce)) });
      return;
    }
    const mine = this.own.includes(origin) && (q.headers["sec-fetch-site"] ?? "same-origin") === "same-origin";
    if (what === "GET allow") { await this.askPerson(a, ask("site")); return; }
    if (what === "POST allow") {
      const { site } = JSON.parse(String(await body(q, 4096))) as { site: string };
      if (!mine || q.headers.origin === undefined || !this.knows(site)) throw new Refused(403, "This cannot be allowed from here.");
      json({ key: this.pageKey(site) });
      return;
    }
    if (what === "POST key") {
      // The copy of the app that is served from here is Limber itself, so nobody has to allow it.
      if (!mine || q.headers.origin === undefined) throw new Refused(403, "Only Limber's own page gets a key this way.");
      json({ key: this.pageKey(origin) });
      return;
    }
    const given = /^Bearer (\S+)$/.exec(q.headers.authorization ?? "")?.[1] ?? "";
    // For programs of this user -----------------------------------------------------------------
    if (what === "POST ask" || what === "GET stay" || what === "POST show") {
      if (q.headers.origin !== undefined || !Home.same(given, home.key("program"))) throw new Refused(401, "This needs the key of this installation.");
      if (what === "POST show") { json({ text: await this.show() }); return; }
      if (what === "GET stay") {
        const leave = ask("quiet") ? () => {} : this.join(ask("by").slice(0, 60) || "An AI app");
        a.writeHead(200, { "content-type": "text/plain" });
        const beat = setInterval(() => a.write("\n"), 10_000);
        a.write("\n");
        a.on("close", () => { clearInterval(beat); leave(); });
        return;
      }
      await this.passOn(q, a);
      return;
    }
    // For pages -----------------------------------------------------------------------------------
    if (!Home.same(given, this.pageKey(origin))) throw new Refused(401, "This page is not connected.");
    const running = (id: string) => { const { now } = this; if (now?.id !== id) throw new Refused(410, "Nobody waits for this any more."); return now; };
    switch (what) {
      case "GET events": this.welcome(q, a, origin, ask("page"), ask("hidden")); return;
      case "POST here": { for (const g of this.guests) if (g.id === ask("page")) g.used = Date.now(); json({}); return; }
      case "POST settled": {
        for (const g of this.guests) if (g.id === ask("page")) g.storing = false;
        for (const look of this.arrival.splice(0)) look();
        json({});
        return;
      }
      case "POST progress": {
        const { id, done, text } = JSON.parse(String(await body(q, 65_536))) as { id: string; done: number; text: string };
        const now = running(id);
        now.begun = true;
        if (text) now.job.progress?.(Math.min(Math.max(Number(done) || 0, 0), 1), String(text).slice(0, 200));
        json({});
        return;
      }
      case "GET file": {
        const found = running(ask("run")).job.files[Number(ask("n"))];
        if (!found) throw new Refused(404, "There is no such file.");
        a.writeHead(200, { "content-type": "application/octet-stream", "content-length": (await stat(found.at)).size });
        createReadStream(found.at).on("error", () => a.destroy()).pipe(a);
        return;
      }
      case "POST answer": {
        const now = running(ask("run"));
        const { head, parts } = unpack(await body(q));
        const { text, failed = false, pictures, files } = head as Ending;
        now.guest.storing = true;
        now.end({ text: String(text), failed, pictures: parts.slice(0, pictures), files: files.map((name, i) => ({ name: String(name), data: parts[pictures + i]! })) });
        json({});
        return;
      }
      case "GET shelf": {
        const row = shelf.read(ask("table"), ask("id"));
        if (!row) throw new Refused(404, "This is not kept here.");
        a.writeHead(200, { "content-type": "application/octet-stream" }).end(row);
        return;
      }
      case "PUT shelf": case "DELETE shelf": {
        const mark: Mark = { table: ask("table"), id: ask("id"), at: Number(ask("at")), ...(q.method === "DELETE" && { gone: true as const }) };
        const kept = mark.gone ? shelf.drop(mark) : shelf.put(mark, await body(q));
        if (kept) for (const g of this.guests) if (g.id !== ask("page")) g.send({ type: "shelf", mark });
        json({ kept });
        return;
      }
      case "GET stage": {
        const row = shelf.readStage();
        if (!row) throw new Refused(404, "Nothing is kept of the stage.");
        a.writeHead(200, { "content-type": "application/octet-stream" }).end(row);
        return;
      }
      case "PUT stage": {
        const note: StageNote = { at: Date.now(), what: ask("what").slice(0, 200), unseen: ask("unseen").slice(0, 60) || null };
        shelf.putStage(note, await body(q));
        json({});
        return;
      }
      case "POST seen": shelf.seen(); json({}); return;
      default: throw new Refused(404, "There is nothing here.");
    }
  }

  /** A page waits here for work. */
  private welcome(q: IncomingMessage, a: ServerResponse, origin: string, id: string, token: string): void {
    const { engine, shelf } = this.set;
    const hidden = Boolean(token) && engine.owns(token);
    if (token && !hidden) throw new Refused(410, "This hidden page is from before.");
    a.writeHead(200, { "content-type": "text/event-stream", "x-accel-buffering": "no" });
    const guest: Guest = { id: id || randomUUID(), hidden, origin, used: Date.now(), storing: false, send: (news) => { if (!a.writableEnded) a.write(`data: ${JSON.stringify(news)}\n\n`); }, end: () => a.end() };
    for (const g of [...this.guests]) if (g.id === guest.id) this.part(g);
    this.guests.add(guest);
    const beat = setInterval(() => { if (!a.writableEnded) a.write(":\n\n"); }, 10_000);
    q.socket.setNoDelay(true);
    a.on("close", () => {
      clearInterval(beat);
      this.guests.delete(guest);
      for (const look of this.arrival.splice(0)) look();
      if (!hidden) this.left = Date.now();
      if (this.now?.guest === guest) this.now.fail(new Error(LEFT));
    });
    a.on("error", () => a.destroy());
    guest.send({ type: "hello", apps: this.apps, folders: this.set.folders, program: this.set.program, shelf: shelf.all, stage: shelf.stage });
    if (!hidden) this.dismiss();
    for (const look of this.arrival.splice(0)) look();
  }

  /** Work that another program brings. Lines of progress go back first, and then the result. */
  private async passOn(q: IncomingMessage, a: ServerResponse): Promise<void> {
    const job = JSON.parse(String(await body(q, 4 * 1024 * 1024))) as Job;
    const stop = new AbortController();
    a.on("close", () => { if (!a.writableFinished) stop.abort(); });
    a.writeHead(200, { "content-type": "application/octet-stream" });
    const beat = setInterval(() => a.write("\n"), 10_000);
    const line = (value: unknown) => a.write(`${JSON.stringify(value)}\n`);
    try {
      const { text, failed, pictures, files } = await this.run({ ...job, signal: stop.signal, progress: (done, words) => line({ done, text: words }) });
      line({ end: { text, failed, pictures: pictures.map((p) => p.length), files: files.map((f) => [f.name, f.data.length]) } });
      for (const part of [...pictures, ...files.map((f) => f.data)]) a.write(part);
    } catch (error) {
      if (!a.destroyed) line({ end: { text: error instanceof Error ? error.message : String(error), failed: true, pictures: [], files: [] } });
    } finally {
      clearInterval(beat);
      a.end();
    }
  }

  /** AI apps that connect to an address instead of starting the program. */
  private async byAddress(q: IncomingMessage, a: ServerResponse): Promise<void> {
    const given = /^Bearer (\S+)$/.exec(q.headers.authorization ?? "")?.[1] ?? "";
    if (!this.set.mcp) throw new Refused(404, "There is nothing here.");
    // A web page has no business here, not even one of ours.
    if (q.headers.origin !== undefined || !Home.same(given, this.set.home.key("mcp"))) throw new Refused(401, "This needs the key that `serve` shows.");
    const stop = new AbortController();
    a.on("close", () => stop.abort());
    const headers = new Headers();
    for (const [k, v] of Object.entries(q.headers)) if (typeof v === "string") headers.set(k, v);
    const data = q.method === "GET" || q.method === "HEAD" ? null : await body(q, 4 * 1024 * 1024);
    const said = await this.set.mcp(new Request(new URL(q.url!, this.address), { method: q.method!, headers, body: data as BodyInit | null, signal: stop.signal }));
    a.writeHead(said.status, Object.fromEntries(said.headers));
    if (said.body) for await (const piece of said.body) a.write(piece);
    a.end();
  }

  /** Asks the person whether a website may work with their AI apps. */
  private async askPerson(a: ServerResponse, site: string): Promise<void> {
    const known = this.knows(site) && !this.own.includes(site);
    const nonce = randomUUID();
    const safe = site.replace(/[<>&"]/g, "");
    a.writeHead(known ? 200 : 403, { "content-type": "text/html; charset=utf-8", "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, "x-frame-options": "DENY" });
    a.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Limber</title><style nonce="${nonce}">
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#3a3f45;color:#eef1f0;font:500 16px/1.5 system-ui,sans-serif}main{max-width:400px;padding:24px;display:grid;gap:16px}h1{margin:0;font-size:20px}p{margin:0}strong{overflow-wrap:anywhere}.row{display:flex;gap:10px}button{font:inherit;color:inherit;background:#474d54;border:1px solid #565d65;border-radius:5px;padding:7px 14px;cursor:pointer}button:first-child{background:#c23d2b;border-color:#c23d2b;font-weight:600}button:focus-visible{outline:2px solid #7fb8da;outline-offset:2px}</style>
<main>${known ? `<h1>Connect Limber to your AI apps?</h1><p>The page at <strong>${safe}</strong> will carry out what your AI apps ask for, and gets the files you tell them to bring in.</p><p>Allow it only if you have just pressed Connect in Limber.</p><div class="row"><button id="yes">Allow</button><button id="no">Not now</button></div><p id="said" role="status"></p>
<script nonce="${nonce}">const site=${JSON.stringify(site).replace(/</g, "\\u003c")};document.getElementById("no").onclick=()=>close();document.getElementById("yes").onclick=async()=>{const r=await fetch("/limber/allow",{method:"POST",body:JSON.stringify({site})});const v=await r.json();if(!r.ok||!opener){document.getElementById("said").textContent=v.error||"Go back to Limber and press Connect again.";return}opener.postMessage({limber:"key",key:v.key},site);close()};</script>` : "<h1>This website is not one Limber knows</h1><p>If it is your own copy of Limber, add its address to \"sites\" in Limber's settings.json and start your AI app again.</p>"}</main></html>`);
  }

  /** The app itself, for the person's browser and for the hidden one. */
  private async serve(q: IncomingMessage, a: ServerResponse, path: string): Promise<void> {
    if (q.method !== "GET" && q.method !== "HEAD") throw new Refused(405, "This can only be read.");
    if (!this.set.app) throw new Refused(404, "This program came without a copy of the app.");
    const file = await pageFile(this.set.app, path);
    if (file === "damaged") throw new Refused(400, "Damaged address.");
    if (!file) throw new Refused(404, "There is no such page.");
    const { data, type, lasting } = file;
    a.writeHead(200, {
      "content-type": type, "content-length": data.length, "content-security-policy": rules(""), "x-frame-options": "DENY",
      "cross-origin-resource-policy": "same-origin", "cross-origin-opener-policy": "same-origin", "cache-control": lasting ? "max-age=31536000, immutable" : "no-cache",
    });
    a.end(q.method === "HEAD" ? undefined : data);
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    for (const g of this.guests) if (g.hidden) await this.sendAway(g); else { g.send({ type: "bye" }); this.part(g); }
    this.server.close();
    await this.set.engine.stop();
    this.server.closeAllConnections();
  }
}
class Asleep extends Error {}

/** Reads what was sent, up to a limit. */
async function body(q: IncomingMessage, most = MOST_BYTES): Promise<Buffer> {
  if (Number(q.headers["content-length"] ?? 0) > most) throw new Refused(413, "This is too large.");
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of q as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > most) throw new Refused(413, "This is too large.");
    parts.push(part);
  }
  return Buffer.concat(parts);
}
