import { request, type IncomingMessage } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Home, writeWhole } from "./home";
import { Hub, type HubSet, type Job, type Result, type Runner } from "./hub";
import { helloWord, PORTS, SPEAKS } from "./wire";

/*
 * Several AI apps can have Limber at the same time, and each starts its own copy of this program. The
 * first one is the hub. The others pass their work on to it, and one of them takes over when it ends.
 */

/** Nothing reached the hub, so the work can safely be tried again. */
class Gone extends Error {}

const get = (port: number, path: string, home: Home, set: { method?: string; body?: string; signal?: AbortSignal | undefined; key?: boolean; wait?: number } = {}): Promise<IncomingMessage> => new Promise((ok, fail) => {
  const q = request({ host: "127.0.0.1", port, path, method: set.method ?? "GET", signal: set.signal, timeout: set.wait ?? 0, headers: { ...(set.key !== false && { authorization: `Bearer ${home.key("program")}` }), ...(set.body !== undefined && { "content-length": Buffer.byteLength(set.body) }) } }, ok);
  q.on("timeout", () => q.destroy(new Gone("No answer.")));
  q.on("error", (e: NodeJS.ErrnoException) => fail(e.code === "ECONNREFUSED" ? new Gone("Nobody listens there.") : e));
  q.end(set.body);
});
const read = async (a: IncomingMessage): Promise<string> => { const parts: Buffer[] = []; for await (const p of a) parts.push(p as Buffer); return String(Buffer.concat(parts)); };

/** Whether a hub of this same installation listens on a port. */
async function isOurs(port: number, home: Home): Promise<boolean> {
  try {
    const nonce = randomBytes(12).toString("hex");
    const a = await get(port, `/limber/hello?as=program&nonce=${nonce}`, home, { key: false, wait: 3000 });
    const said = JSON.parse(await read(a)) as { limber?: number; proof?: string };
    if (typeof said.proof !== "string" || !Home.same(said.proof, home.proof(home.key("program"), helloWord(port, nonce)))) return false;
    if (said.limber !== SPEAKS) throw new Error("Another AI app runs a different version of Limber's program. Update it, or close that app.");
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Another AI app")) throw error;
    return false;
  }
}

interface End { readonly text: string; readonly failed: boolean; readonly pictures: readonly number[]; readonly files: readonly (readonly [string, number])[] }

/** Passes work on to the hub that another AI app's program runs. */
class Relay implements Runner {
  private stay = new AbortController();
  constructor(readonly port: number, private readonly home: Home) {}
  /** Tells the hub who is here for as long as it lasts, and calls `ended` when the hub is gone. */
  async join(by: string | null, ended: () => void): Promise<void> {
    this.stay.abort();
    const stay = this.stay = new AbortController();
    const a = await get(this.port, `/limber/stay?${by === null ? "quiet=1" : `by=${encodeURIComponent(by)}`}`, this.home, { signal: stay.signal });
    if (a.statusCode !== 200) throw new Error("The other program did not let this one in.");
    a.resume();
    a.on("error", () => {});
    a.on("close", () => { if (!stay.signal.aborted) ended(); });
  }
  async run(job: Job): Promise<Result> {
    const a = await get(this.port, "/limber/ask", this.home, { method: "POST", signal: job.signal, body: JSON.stringify({ name: job.name, settings: job.settings, by: job.by, files: job.files }) });
    if (a.statusCode !== 200) throw new Error((JSON.parse(await read(a)) as { error?: string }).error ?? "The other program refused this.");
    let rest = Buffer.alloc(0);
    let end: End | null = null;
    const data: Buffer[] = [];
    for await (const piece of a as AsyncIterable<Buffer>) {
      if (end) { data.push(piece); continue; }
      rest = Buffer.concat([rest, piece]);
      for (let at = rest.indexOf(10); at >= 0 && !end; at = rest.indexOf(10)) {
        const line = String(rest.subarray(0, at));
        rest = rest.subarray(at + 1);
        if (!line) continue;
        const said = JSON.parse(line) as { done?: number; text?: string; end?: End };
        if (said.end) { end = said.end; data.push(rest); } else job.progress?.(said.done ?? 0, said.text ?? "");
      }
    }
    if (!end) throw new Error("The other program ended in the middle of this. Call get_state to see how things are, and try again.");
    const all = Buffer.concat(data);
    let at = 0;
    const next = (size: number) => { at += size; return all.subarray(at - size, at); };
    const result = { text: end.text, failed: end.failed, pictures: end.pictures.map(next), files: end.files.map(([name, size]) => ({ name, data: next(size) })) };
    if (at !== all.length) throw new Error("The answer was cut off. Try again.");
    return result;
  }
  async show(): Promise<string> { return (JSON.parse(await read(await get(this.port, "/limber/show", this.home, { method: "POST", body: "" }))) as { text: string }).text; }
  async close(): Promise<void> { this.stay.abort(); }
}

export class Line implements Runner {
  private now: Promise<Hub | Relay> | null = null;
  private closed = false;
  private leave: (() => void) | null = null;
  /** `name` is null for the desktop app, which is here for others and asks for nothing itself. */
  constructor(private readonly set: HubSet, private name: string | null = "An AI app") {}

  /** The name the AI app gave itself, for showing. */
  called(name: string): void {
    if (name === this.name) return;
    this.name = name;
    void this.now?.then(async (n) => {
      if (n instanceof Hub) { this.leave?.(); this.leave = n.join(name); } else await n.join(name, this.lost);
    }).catch(() => {});
  }

  open(): Promise<Hub | Relay> {
    this.now ??= this.find().catch((e: unknown) => { this.now = null; throw e; });
    return this.now;
  }
  /** The other program ended. Whoever comes first takes over, so that pages find a hub again. */
  private readonly lost = (): void => {
    this.now = null;
    if (!this.closed) setTimeout(() => { if (!this.closed) void this.open().catch((e: Error) => this.set.say(e.message)); }, 100 + Math.random() * 500);
  };
  private async find(): Promise<Hub | Relay> {
    const { home, say } = this.set;
    const note = join(home.folder, "hub.json");
    const last = (() => { try { return (JSON.parse(readFileSync(note, "utf8")) as { port: number }).port; } catch { return 0; } })();
    const relay = async (port: number) => { const r = new Relay(port, home); await r.join(this.name, this.lost); say(`Works through the program of another AI app, on port ${port}.`); return r; };
    if ((PORTS as readonly number[]).includes(last) && await isOurs(last, home)) return relay(last);
    for (const port of PORTS) {
      const hub = new Hub(this.set);
      if (await hub.listen(port)) {
        writeWhole(note, JSON.stringify({ port }));
        if (this.name !== null) this.leave = hub.join(this.name);
        say(`Listens at ${hub.address}, for this computer only.`);
        return hub;
      }
      if (await isOurs(port, home)) return relay(port);
    }
    throw new Error(`The ports ${PORTS[0]} to ${PORTS.at(-1)} are all used by other programs.`);
  }

  async run(job: Job): Promise<Result> { return this.again((r) => r.run(job)); }
  async show(): Promise<string> { return this.again((r) => r.show()); }
  private async again<T>(job: (r: Runner) => Promise<T>): Promise<T> {
    for (let tries = 0; ; tries++) {
      try { return await job(await this.open()); } catch (error) {
        if (!(error instanceof Gone) || tries > 3) throw error;
        this.now = null;
        await new Promise((ok) => setTimeout(ok, 300));
      }
    }
  }
  async close(): Promise<void> {
    this.closed = true;
    const now = await this.now?.catch(() => null);
    this.leave?.();
    await now?.close();
  }
}
