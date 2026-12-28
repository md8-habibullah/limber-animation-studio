import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { readBlend } from "../bridge/blender";
import { type Engine, noScreen } from "../bridge/engine";
import { Folders } from "../bridge/folders";
import type { Guide } from "../bridge/guide";
import { Home, patiently } from "../bridge/home";
import { Hub, type HubSet, type Job, SITE } from "../bridge/hub";
import { Shelf } from "../bridge/shelf";
import { makeServer } from "../bridge/tools";
import { listen, type News, pack } from "../bridge/wire";

const made: string[] = [];
const folder = () => { const f = mkdtempSync(join(tmpdir(), "limber-test-")); made.push(f); return f; };
afterAll(() => { for (const f of made) rmSync(f, { recursive: true, force: true, maxRetries: 5 }); });
const bytes = (text: string) => new TextEncoder().encode(text);

const open: { close(): Promise<void> }[] = [];
afterEach(async () => { for (const h of open.splice(0)) await h.close(); vi.unstubAllEnvs(); });

/** A hidden app that only counts what it is told. Its token is "mine". */
const engineOf = () => {
  const busy: boolean[] = [];
  const engine = { onquit() {}, async start() { throw new Error("No hidden app in this test."); }, async stop() {}, busy: (on: boolean) => { busy.push(on); }, owns: (t: string) => t === "mine", showPerson() {} } as unknown as Engine;
  return { engine, busy };
};
const setOf = () => {
  const at = folder();
  mkdirSync(join(at, "app"));
  const { engine, busy } = engineOf();
  const set: HubSet = { home: new Home(join(at, "home")), shelf: new Shelf(join(at, "shelf")), engine, app: join(at, "app"), version: "1", folders: [], program: "/limber.mjs", say() {} };
  return { set, engine, busy, at };
};
const begin = async (set: HubSet) => {
  const hub = new Hub(set);
  expect(await hub.listen(0)).toBe(true);
  // Port 0 means any free one.
  (hub as { port: number }).port = (hub as unknown as { server: { address(): { port: number } } }).server.address().port;
  open.push(hub);
  return hub;
};
/** A page that does what `work` says. */
const page = async (hub: Hub, set: HubSet, id: string, work: (run: Extract<News, { type: "run" }>, post: (path: string, body: Blob | string) => Promise<Response>) => Promise<void> | void, query = "") => {
  const headers = { origin: SITE, authorization: `Bearer ${set.home.key(`page ${SITE}`)}` };
  const post = (path: string, body: Blob | string) => fetch(`${hub.address}/limber/${path}`, { method: "POST", headers, body });
  const stop = new AbortController();
  const news: News[] = [];
  const events = await fetch(`${hub.address}/limber/events?page=${id}${query}`, { headers, signal: stop.signal });
  expect(events.status).toBe(200);
  void listen(events.body!, (n) => { news.push(n); if (n.type === "run") void work(n, post); }).catch(() => {});
  return { news, post, leave: () => stop.abort() };
};
const job = (name: string, more: Partial<Job> = {}): Job => ({ name, settings: {}, by: "Test", files: [], ...more });
const done = (text: string) => pack({ text, pictures: 0, files: [] });
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

describe("a page that can do no more work", () => {
  // The hub waits 8 seconds for a page to begin.
  it("has its work done by another one when it was put to sleep", async () => {
    const { set, busy } = setOf();
    const hub = await begin(set);
    const other = await page(hub, set, "awake", async (run, post) => { await post(`answer?run=${run.id}`, done("done by the other")); });
    const asleep = await page(hub, set, "asleep", () => {});
    await pause(20);
    await asleep.post("here?page=asleep", "{}");
    expect((await hub.run(job("export"))).text).toBe("done by the other");
    expect(asleep.news.filter((n) => n.type === "run")).toHaveLength(1);
    expect(other.news.filter((n) => n.type === "run")).toHaveLength(1);
    expect(busy).toEqual([true, false, true, false]);
  });

  it("gets nothing more once the hidden app has ended", async () => {
    const { set, engine } = setOf();
    const hub = await begin(set);
    const hidden = await page(hub, set, "h", () => {}, "&hidden=mine");
    engine.onquit();
    // Both are told and asked before the connection has had time to close.
    hub.join("Cursor");
    await expect(hub.run(job("export"))).rejects.toThrow("No hidden app in this test.");
    expect(hidden.news.filter((n) => n.type === "run")).toEqual([]);
  });
});

// A stopped job is given up on after 10 seconds, so this waits longer than that.
it("counts a stopped job as over only once", async () => {
  const { set, busy } = setOf();
  const hub = await begin(set);
  const stop = new AbortController();
  await page(hub, set, "p", async (run, post) => {
    await post("progress", JSON.stringify({ id: run.id, done: 0, text: "" }));
    stop.abort();
    await post(`answer?run=${run.id}`, done("It was stopped."));
  });
  await hub.run(job("long", { signal: stop.signal }));
  await pause(10_500);
  expect(busy).toEqual([true, false]);
});

describe("a hub that begins to listen", () => {
  it("reads what another program kept on the shelf meanwhile", async () => {
    const { set, at } = setOf();
    new Shelf(join(at, "shelf")).put({ table: "motions", id: "a", at: 5 }, bytes("row"));
    expect(set.shelf.all).toEqual([]);
    const hub = await begin(set);
    const p = await page(hub, set, "p", () => {});
    await expect.poll(() => p.news[0]).toMatchObject({ type: "hello", shelf: [{ table: "motions", id: "a", at: 5 }] });
  });
  it("tells a hidden app whether it is still its own", async () => {
    const hub = await begin(setOf().set);
    const hello = (query: string) => new Promise<{ yours?: boolean }>((ok, fail) => {
      request(`${hub.address}/limber/hello?nonce=1${query}`, (a) => { let text = ""; a.on("data", (d: Buffer) => { text += String(d); }); a.on("end", () => ok(JSON.parse(text) as { yours?: boolean })); }).on("error", fail).end();
    });
    expect((await hello("&hidden=mine")).yours).toBe(true);
    expect((await hello("&hidden=old")).yours).toBe(false);
    expect(await hello("")).not.toHaveProperty("yours");
  });
});

// The stand-in for Blender is a script, which Windows cannot start as a program.
describe.skipIf(process.platform === "win32")("opening a .blend file", () => {
  /** Stands in for Blender. What it was started with is what it "makes". */
  const blender = () => {
    const at = join(folder(), "blender");
    writeFileSync(at, `#!${process.execPath}\nconst args = process.argv.slice(2);\nrequire("node:fs").writeFileSync(args[args.indexOf("--") + 1], JSON.stringify(args.slice(args.indexOf("--") + 2)));\n`);
    chmodSync(at, 0o755);
    vi.stubEnv("LIMBER_BLENDER", at);
  };
  const told = (made: Uint8Array) => (JSON.parse(String(Buffer.from(made))) as string[]).map((a) => JSON.parse(a) as unknown);

  it("tells the script which folders pictures may come from", async () => {
    blender();
    expect(told(await readBlend(bytes("BLENDER"), undefined, ["/a", "/b \"c\""]))).toEqual([["/a", "/b \"c\""]]);
    expect(told(await readBlend(bytes("BLENDER")))).toEqual([null]);
  });
  it("allows the folders of the AI app when it asks for one", async () => {
    blender();
    const inside = folder();
    writeFileSync(join(inside, "a.blend"), "BLENDER");
    const folders = new Folders([inside], false);
    let got: unknown;
    const runner = { called() {}, close: async () => {}, show: async () => "", run: async (j: Job) => { got = told(readFileSync(j.files[0]!.at)); return { text: "done", failed: false, pictures: [], files: [] }; } };
    const [to, from] = [new PassThrough(), new PassThrough()];
    const served = serveStdio(() => makeServer({ runner, folders, guide: {} as Guide, version: "1", simple: true }), { transport: new StdioServerTransport(to, from) });
    from.resume();
    const say = (line: object) => to.write(`${JSON.stringify({ jsonrpc: "2.0", ...line })}\n`);
    say({ id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "1" } } });
    say({ method: "notifications/initialized" });
    say({ id: 1, method: "tools/call", params: { name: "import_files", arguments: { file: "a.blend" } } });
    await expect.poll(() => got).toEqual([folders.all]);
    await served.close();
  });
});

describe("the hidden app without a screen", () => {
  it("asks for none on a Linux computer that has none", () => {
    expect(noScreen({}, "linux")).toContain("--ozone-platform=headless");
    expect(noScreen({ DISPLAY: ":0" }, "linux")).toEqual([]);
    expect(noScreen({ WAYLAND_DISPLAY: "wayland-1" }, "linux")).toEqual([]);
    expect(noScreen({}, "win32")).toEqual([]);
  });
});

describe("a file that Windows still holds", () => {
  const busy = (times: number, code = "EPERM") => { let n = 0; return { move: () => { if (n++ < times) throw Object.assign(new Error(code), { code }); }, get tries() { return n; } }; };
  it("is moved as soon as it is let go", () => { const f = busy(3); patiently(f.move, "win32"); expect(f.tries).toBe(4); });
  it("is given up after a while", () => { const f = busy(99, "EBUSY"); expect(() => patiently(f.move, "win32", 4)).toThrow("EBUSY"); expect(f.tries).toBe(4); });
  it("is not tried again for another reason, or on another system", () => {
    const full = busy(1, "ENOSPC"), linux = busy(1);
    expect(() => patiently(full.move, "win32")).toThrow("ENOSPC");
    expect(() => patiently(linux.move, "linux")).toThrow("EPERM");
  });
});

describe("a hidden app that starts slowly", () => {
  const slow = async () => {
    const { set, engine } = setOf();
    const seen = { starts: 0, stops: 0 };
    engine.start = async () => { seen.starts++; };
    engine.stop = async () => { seen.stops++; engine.onquit(); };
    const quick = { ...set, patience: 200 };
    return { set: quick, engine, seen, hub: await begin(quick) };
  };
  it("goes on starting, and does the work when it is asked again", async () => {
    const { set, hub, seen } = await slow();
    await expect(hub.run(job("get_state"))).rejects.toThrow(/still starting.*Ask for the same again/);
    expect(seen.stops).toBe(0);
    await page(hub, set, "h", async (run, post) => { await post(`answer?run=${run.id}`, done("here it is")); }, "&hidden=mine");
    expect((await hub.run(job("get_state"))).text).toBe("here it is");
    expect(seen.stops).toBe(0);
  });
  it("is given up when it never comes, and can be started anew", async () => {
    const { hub, seen } = await slow();
    for (let n = 0; n < 2; n++) await expect(hub.run(job("get_state"))).rejects.toThrow("still starting");
    await expect(hub.run(job("get_state"))).rejects.toThrow("Limber could not start hidden. Ask the user to open Limber");
    expect(seen.stops).toBe(1);
    await expect(hub.run(job("get_state"))).rejects.toThrow("still starting");
  });
  it("is not said to be starting when it has crashed", async () => {
    const { hub, engine } = await slow();
    const asked = hub.run(job("get_state"));
    setTimeout(() => engine.onquit(), 60);
    await expect(asked).rejects.toThrow("could not start hidden");
  });
});
