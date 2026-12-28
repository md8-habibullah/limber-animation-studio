import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { PassThrough } from "node:stream";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { browsers, type Engine } from "../bridge/engine";
import { cleanName, Folders } from "../bridge/folders";
import { Guide, inWords } from "../bridge/guide";
import { Home, homeOf } from "../bridge/home";
import { Hub, type HubSet, type Job, SITE } from "../bridge/hub";
import { Line } from "../bridge/line";
import { readArguments } from "../bridge/main";
import { Shelf } from "../bridge/shelf";
import { appName, makeServer, OTHERS, TOOLS } from "../bridge/tools";
import { DESKTOP, helloWord, listen, type News, pack, proofOf, unpack } from "../bridge/wire";
import { checked, type Schema } from "../src/commands/fields";
import { BODY_PARTS, type CommandName, infoOf, NAMES, schemaOf } from "../src/commands/list";

const WINDOWS = process.platform === "win32";
const made: string[] = [];
const folder = () => { const f = mkdtempSync(join(tmpdir(), "limber-test-")); made.push(f); return f; };
afterAll(() => { for (const f of made) rmSync(f, { recursive: true, force: true, maxRetries: 5 }); });
const bytes = (text: string) => new TextEncoder().encode(text);

describe("the folders an AI app may use", () => {
  const set = (overwrite = false) => {
    const outer = folder();
    const inner = join(outer, "allowed");
    mkdirSync(join(inner, "models"), { recursive: true });
    writeFileSync(join(outer, "secret.glb"), "secret");
    writeFileSync(join(outer, "allowed-too.glb"), "neighbour");
    writeFileSync(join(inner, "models", "knight.glb"), "knight");
    writeFileSync(join(inner, "notes.docx"), "no");
    return { outer, inner, folders: new Folders([inner], overwrite) };
  };
  it("finds files by a short or a whole path", () => {
    const { inner, folders } = set();
    expect(folders.find("models/knight.glb")).toMatchObject([{ path: "knight.glb", size: 6 }]);
    expect(folders.find(join(inner, "models", "knight.glb"))).toHaveLength(1);
    expect(folders.find("models").map((f) => f.path)).toEqual(["knight.glb"]);
    expect(folders.list().files.map((f) => f.path)).toEqual(["models/knight.glb"]);
  });
  it("names what is there when a file is not", () => {
    expect(() => set().folders.find("models/knigt.glb")).toThrow(/no file at models\/knigt\.glb.*knight\.glb/s);
  });
  it("never leaves the allowed folders", () => {
    const { outer, folders } = set();
    for (const path of ["../secret.glb", join(outer, "secret.glb"), "models/../../secret.glb", "../allowed-too.glb", outer, "/etc/passwd", "../does-not-exist.glb", "file:///etc/passwd"]) expect(() => folders.find(path), path).toThrow(/not in a folder Limber may use|not a path/);
  });
  it("does not follow a link that leads out", async () => {
    const { outer, inner } = set();
    symlinkSync(outer, join(inner, "way-out"), "junction");
    const folders = new Folders([inner], true);
    expect(() => folders.find("way-out/secret.glb")).toThrow(/not in a folder/);
    expect(folders.list().files.map((f) => f.path)).toEqual(["models/knight.glb"]);
    await expect(folders.write("a.glb", bytes("x"), "way-out/new.glb")).rejects.toThrow(/not in a folder/);
    await expect(folders.write("a.glb", bytes("x"), "way-out/deep/er/new.glb")).rejects.toThrow(/not in a folder/);
    expect(existsSync(join(outer, "deep"))).toBe(false);
    if (WINDOWS) return; // Links to files need special rights there.
    symlinkSync(join(outer, "secret.glb"), join(inner, "file-out.glb"));
    symlinkSync(join(outer, "nowhere.glb"), join(inner, "dangling.glb"));
    await expect(folders.write("a.glb", bytes("x"), "file-out.glb")).rejects.toThrow(/not in a folder/);
    await expect(folders.write("a.glb", bytes("x"), "dangling.glb")).rejects.toThrow(/leads nowhere/);
    expect(readFileSync(join(outer, "secret.glb"), "utf8")).toBe("secret");
    expect(existsSync(join(outer, "nowhere.glb"))).toBe(false);
  });
  it("gives a new file a number instead of writing over one", async () => {
    const { inner, folders } = set();
    const at = [await folders.write("Walk.fbx", bytes("1")), await folders.write("Walk.fbx", bytes("2")), await folders.write("Walk.fbx", bytes("3"), "walk/first")];
    expect(at.map((p) => p.slice(folders.all[0]!.length + 1).replaceAll("\\", "/"))).toEqual(["Walk.fbx", "Walk 2.fbx", "walk/first.fbx"]);
    expect(readFileSync(join(inner, "Walk.fbx"), "utf8")).toBe("1");
  });
  it("writes over a file only when that was allowed", async () => {
    const { inner, folders } = set(true);
    await folders.write("Walk.fbx", bytes("1"));
    await folders.write("Walk.fbx", bytes("2"));
    expect(readFileSync(join(inner, "Walk.fbx"), "utf8")).toBe("2");
  });
  it("keeps the ending that fits the file, whatever was asked for", async () => {
    const { folders } = set();
    for (const [asked, name] of [["run.bat", "run.bat.glb"], ["models/", "a.glb"], [".bashrc", "_.bashrc.glb"], ["con", "_con.glb"], ["what?.glb", "what_.glb"]] as const) expect((await folders.write("a.glb", bytes("x"), asked)).split(/[\\/]/).at(-1), asked).toBe(name);
  });
  it("puts files that belong together into a new folder, inside the allowed one", async () => {
    const { outer, inner, folders } = set();
    const files = [{ path: "Walk.fbx", data: bytes("w") }, { path: "Editor/LimberImport.cs", data: bytes("c") }];
    const under = (p: string) => p.slice(folders.all[0]!.length + 1).replaceAll("\\", "/");
    const first = await folders.writeAll("Walk_for_unity", files);
    expect([first.folder, ...first.written].map(under)).toEqual(["Walk_for_unity", "Walk_for_unity/Walk.fbx", "Walk_for_unity/Editor/LimberImport.cs"]);
    expect(under((await folders.writeAll("Walk_for_unity", files)).folder)).toBe("Walk_for_unity 2");
    // Asked for by a file's name, or by a folder that is there.
    expect(under((await folders.writeAll("Walk_for_unity", files, "game/hero.fbx")).folder)).toBe("game/hero");
    expect(under((await folders.writeAll("Walk_for_unity", files, "models/")).folder)).toBe("models/Walk_for_unity");
    expect(under((await folders.writeAll("Walk_for_unity", files, inner)).folder)).toBe("Walk_for_unity 3");
    await expect(folders.writeAll("x", files, "../out")).rejects.toThrow(/not in a folder/);
    const sly = await folders.writeAll("..", [{ path: "../../../evil.txt", data: bytes("e") }, { path: "b.txt", data: bytes("b") }]);
    for (const at of sly.written) expect(at.startsWith(folders.all[0]!), at).toBe(true);
    expect(existsSync(join(outer, "evil.txt"))).toBe(false);
  });
  it("cleans names no system would take", () => {
    expect(cleanName("a:b*c?.fbx")).toBe("a_b_c_.fbx");
    expect(cleanName("NUL.fbx")).toBe("_NUL.fbx");
    expect(cleanName("হাঁটা.fbx")).toBe("হাঁটা.fbx".normalize("NFC"));
    expect(cleanName("...")).toBe("file");
  });
});

describe("the installation", () => {
  it("keeps one secret, readable only by this user", () => {
    const at = join(folder(), "home");
    const [a, b] = [new Home(at), new Home(at)];
    expect(a.key("mcp")).toBe(b.key("mcp"));
    expect(new Set(["mcp", "program", "page https://a.example", "page https://b.example"].map((w) => a.key(w))).size).toBe(4);
    if (!WINDOWS) expect([statSync(at).mode & 0o777, statSync(join(at, "settings.json")).mode & 0o777]).toEqual([0o700, 0o600]);
  });
  it("says so when its settings are damaged, and does not write over them", () => {
    const at = folder();
    writeFileSync(join(at, "settings.json"), "{ oops");
    expect(() => new Home(at)).toThrow(/damaged/);
    expect(readFileSync(join(at, "settings.json"), "utf8")).toBe("{ oops");
  });
  it("has its folder where each system keeps such things", () => {
    expect(homeOf({ LIMBER_HOME: "/x" })).toBe("/x");
    expect(homeOf({}).endsWith(".limber")).toBe(true);
  });
  it("proves that it knows a key the same way in a page and in the program", async () => {
    const home = new Home(folder());
    expect(await proofOf(home.key("page x"), "hello 1")).toBe(home.proof(home.key("page x"), "hello 1"));
  });
  it("looks for browsers where they are on each system", () => {
    expect(browsers({ LIMBER_BROWSER: "/my/own" })).toEqual(["/my/own"]);
    expect(browsers({ ProgramFiles: "C:\\P", "ProgramFiles(x86)": "C:\\P86", LOCALAPPDATA: "C:\\L" }, "win32")[0]).toBe("C:\\P86\\Microsoft\\Edge\\Application\\msedge.exe");
    expect(browsers({ PATH: ["/snap/bin", "/usr/bin"].join(WINDOWS ? ";" : ":") }, "linux").map((p) => p.replaceAll("\\", "/"))[0]).toBe("/usr/bin/google-chrome-stable");
  });
});

describe("what is kept on disk", () => {
  it("lets the newer one win, whoever brings it", () => {
    const at = folder();
    const shelf = new Shelf(at);
    expect(shelf.put({ table: "motions", id: "a", at: 5 }, bytes("new"))).toBe(true);
    expect(shelf.put({ table: "motions", id: "a", at: 4 }, bytes("old"))).toBe(false);
    expect(String(Buffer.from(new Shelf(at).read("motions", "a")!))).toBe("new");
  });
  it("remembers what was deleted, so an old copy does not bring it back", () => {
    const at = folder();
    const shelf = new Shelf(at);
    shelf.put({ table: "motions", id: "a", at: 5 }, bytes("x"));
    expect(shelf.drop({ table: "motions", id: "a", at: 6, gone: true })).toBe(true);
    expect(shelf.read("motions", "a")).toBeNull();
    expect(new Shelf(at).put({ table: "motions", id: "a", at: 5 }, bytes("x"))).toBe(false);
    expect(new Shelf(at).all).toEqual([{ table: "motions", id: "a", at: 6, gone: true }]);
  });
  it("takes only what Limber keeps, and never a path from outside", () => {
    const at = join(folder(), "shelf");
    const shelf = new Shelf(at);
    expect(() => shelf.put({ table: "passwords", id: "a", at: 1 }, bytes("x"))).toThrow();
    expect(() => shelf.put({ table: "motions", id: "a", at: Number.NaN }, bytes("x"))).toThrow();
    shelf.put({ table: "motions", id: "../../../escape", at: 1 }, bytes("x"));
    expect(readdirSync(join(at, ".."))).toEqual(["shelf"]);
  });
});

describe("messages", () => {
  it("come out as they went in", async () => {
    const { head, parts } = unpack(new Uint8Array(await pack({ text: "গতি" }, [new Blob(["one"]), new Blob([]), new Blob(["three"])]).arrayBuffer()));
    expect(head).toEqual({ text: "গতি" });
    expect(parts.map((p) => String(Buffer.from(p)))).toEqual(["one", "", "three"]);
  });
  it("are refused when a piece is missing", async () => {
    const whole = new Uint8Array(await pack({}, [new Blob(["12345"])]).arrayBuffer());
    for (const n of [0, 3, 10, whole.length - 1]) expect(() => unpack(whole.slice(0, n)), String(n)).toThrow();
  });
  it("are read from a stream that is cut anywhere", async () => {
    const data = bytes(':\n\ndata: {"type":"apps","apps":["ঐ"]}\n\ndata: {"type":"bye"}\n\n');
    for (const size of [1, 7, 500]) {
      const got: News[] = [];
      await listen(new ReadableStream({ start(c) { for (let i = 0; i < data.length; i += size) c.enqueue(data.slice(i, i + size)); c.close(); } }), (n) => got.push(n));
      expect(got).toEqual([{ type: "apps", apps: ["ঐ"] }, { type: "bye" }]);
    }
  });
});

describe("the words the program is started with", () => {
  it("are read the way AI apps write them", () => {
    expect(readArguments([])).toEqual({ command: "mcp", folders: [], overwrite: null, simple: false, rest: 5 });
    expect(readArguments(["--folder", "/a", "/b c", "--overwrite", "true"])).toMatchObject({ folders: ["/a", "/b c"], overwrite: true });
    expect(readArguments(["--folder", "/a", "--folder=/b", "--overwrite", "false", "--simple"])).toMatchObject({ folders: ["/a", "/b"], overwrite: false, simple: true });
    // What was not filled in arrives as it stands in the package.
    expect(readArguments(["--folder", "${user_config.folders}", "--overwrite", "${user_config.overwrite}"])).toMatchObject({ folders: [], overwrite: false });
    expect(readArguments(["serve", "--rest", "0.5"])).toMatchObject({ command: "serve", rest: 0.5 });
    expect(() => readArguments(["--fodler", "x"])).toThrow(/--fodler/);
  });
});

describe("the tools", () => {
  it("cover every command, and leave out what only a person can do", () => {
    expect(new Set([...TOOLS, ...OTHERS]).size).toBe(NAMES.filter((n) => !infoOf(n).screen).length);
    expect(TOOLS.length).toBeLessThanOrEqual(24);
    for (const n of [...TOOLS, ...OTHERS]) expect(infoOf(n).screen, n).toBeFalsy();
  });
  it("explain every setting in words", () => {
    for (const n of [...TOOLS, ...OTHERS]) for (const line of inWords(schemaOf(n))) expect(line, `${n} ${line}`).toMatch(/^ *- \w+ \([^)]+\): \S/);
  });
  it("show an AI app by a name fit for the screen", () => {
    expect(appName("claude-ai")).toBe("Claude");
    expect(appName("my-agent", "My agent")).toBe("My agent");
    expect(appName("<img src=x onerror=alert(1)>")).not.toMatch(/[<>=]/);
    expect(appName(undefined)).toBe("An AI app");
  });

  /** Speaks to the tools line by line, as an AI app does, and gives back what reached Limber. */
  const talk = async (lines: readonly object[]) => {
    const [to, from] = [new PassThrough(), new PassThrough()];
    const jobs: Job[] = [];
    const inside = folder();
    writeFileSync(join(inside, "a.limber"), "x");
    const runner = { called() {}, close: async () => {}, show: async () => "", run: async (job: Job) => { jobs.push(job); return { text: "done", failed: false, pictures: [], files: [] }; } };
    const served = serveStdio(() => makeServer({ runner, folders: new Folders([inside], false), guide: {} as Guide, version: "1", simple: true }), { transport: new StdioServerTransport(to, from) });
    const answers: { id?: number; error?: unknown }[] = [];
    let rest = "";
    from.on("data", (d: Buffer) => { const all = (rest + String(d)).split("\n"); rest = all.pop()!; for (const l of all) if (l) answers.push(JSON.parse(l) as { id?: number }); });
    for (const [id, line] of lines.entries()) {
      to.write(`${JSON.stringify({ jsonrpc: "2.0", ...("notify" in line ? { method: line.notify } : { id, ...line }) })}\n`);
      if (!("notify" in line)) await expect.poll(() => answers.some((a) => a.id === id)).toBe(true);
    }
    await served.close();
    expect(answers.filter((a) => a.error)).toEqual([]);
    return jobs;
  };
  const info = { name: "claude-code", title: "Claude Code", version: "2" };
  it("know who is asking, from apps of the new kind and the old", async () => {
    const said = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": info, "io.modelcontextprotocol/clientCapabilities": {} };
    expect((await talk([{ method: "tools/call", params: { name: "get_state", arguments: {}, _meta: said } }])).map((j) => j.by)).toEqual(["Claude Code"]);
    expect((await talk([{ method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "cursor-vscode", version: "1" } } }, { notify: "notifications/initialized" }, { method: "tools/call", params: { name: "get_state", arguments: {} } }])).map((j) => j.by)).toEqual(["Cursor"]);
  });
  it("take one path under `file` where files are read", async () => {
    const start = [{ method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: info } }, { notify: "notifications/initialized" }];
    const [job] = await talk([...start, { method: "tools/call", params: { name: "import_files", arguments: { file: "a.limber" } } }]);
    expect(job!.files.map((f) => basename(f.path))).toEqual(["a.limber"]);
  });
});

describe("the skill", () => {
  const skill = join(import.meta.dirname, "..", "skills", "limber");
  const main = readFileSync(join(skill, "SKILL.md"), "utf8");
  const guide = new Guide(skill);
  const texts = [main, ...guide.topics.map((t) => guide.read(t.id))];
  /** Every name a setting can have, at any depth, and every word one can be set to. */
  const words = new Set<string>(["true", "false", "limber", ...NAMES, "list_files", "open_limber", "how_to", "run_command", "loop"]);
  const gather = (s: Schema): void => { s.enum?.forEach((w) => words.add(w)); Object.entries(s.properties ?? {}).forEach(([k, v]) => { words.add(k); gather(v); }); if (s.items) gather(s.items); };
  for (const n of NAMES) gather(schemaOf(n));

  it("has the heading that AI apps read", () => {
    const [, head] = /^---\n([\s\S]+?)\n---\n/.exec(main.replaceAll("\r", ""))!;
    expect(head).toMatch(/^name: limber$/m);
    expect(/^description: (.+)$/m.exec(head!)![1]!.length).toBeLessThanOrEqual(1024);
    expect(head!.split("\n").every((l) => /^[a-z]+: \S/.test(l) && !l.slice(l.indexOf(":") + 1).includes(": "))).toBe(true);
  });
  it("names each guide, and each guide says what it is for", () => {
    expect(guide.topics.length).toBeGreaterThan(4);
    for (const { id, about } of guide.topics) {
      expect(main, id).toContain(`(references/${id}.md)`);
      expect(about.length, id).toBeGreaterThan(30);
      expect(about.length, id).toBeLessThan(200);
      expect(NAMES as readonly string[], id).not.toContain(id);
    }
    for (const [, file] of main.matchAll(/\]\((references\/[^)]+)\)/g)) expect(existsSync(join(skill, file!)), file).toBe(true);
  });
  it("finds a guide by a word near its name, and explains commands", () => {
    expect(guide.read("engine")).toContain("Unreal");
    expect(guide.read("posing")).toContain("Hands on hips");
    expect(guide.read("walk_path")).toContain("path (list");
    expect(() => guide.read("taxes")).toThrow(/Topics:/);
  });
  it("names only commands, settings and values that exist", () => {
    let tried = 0;
    for (const text of texts) for (const [, code] of text.matchAll(/`([^`]+)`/g)) {
      const call = /^(\w+) (\{.+\})$/.exec(code!);
      if (call) {
        const value = JSON.parse(call[2]!.replace(/(\w+):/g, '"$1":')) as unknown;
        const { required: _, ...open } = schemaOf(call[1] as CommandName);
        expect(() => checked(open as Schema, value), code).not.toThrow();
        tried++;
      } else if (/^\w+: /.test(code!)) {
        const [, name, value] = /^(\w+): (.+)$/.exec(code!)!;
        const some = NAMES.map((n) => schemaOf(n)).flatMap(function all(s: Schema): Schema[] { return [...(s.properties?.[name!] ? [s.properties[name!]!] : []), ...Object.values(s.properties ?? {}).flatMap(all), ...(s.items ? all(s.items) : [])]; });
        expect(some.some((s) => { try { checked(s, JSON.parse(value!)); return true; } catch { return false; } }), code).toBe(true);
        tried++;
      } else if (/^[a-z]+(_[a-z]+)*$/.test(code!)) expect([...words, ...BODY_PARTS, "upper_arm", "lower_arm", "root"], code).toContain(code);
    }
    expect(tried).toBeGreaterThan(20);
  });
});

// The meeting point -----------------------------------------------------------------------------------
const open: { close(): Promise<void> }[] = [];
afterEach(async () => { for (const h of open.splice(0)) await h.close(); });

const setOf = (more: Partial<HubSet> = {}): HubSet => {
  const at = folder();
  const app = join(at, "app");
  mkdirSync(join(app, "assets"), { recursive: true });
  writeFileSync(join(app, "index.html"), "<!doctype html>Limber");
  writeFileSync(join(app, "assets", "a.js"), "1");
  writeFileSync(join(at, "outside.txt"), "outside");
  const engine = { onquit() {}, async start() { throw new Error("No hidden app in this test."); }, async stop() {}, busy() {}, owns: () => false, showPerson() {} } as unknown as Engine;
  return { home: new Home(join(at, "home")), shelf: new Shelf(join(at, "shelf")), engine, app, version: "1.2.3", folders: ["/allowed"], program: "/limber.mjs", say() {}, ...more };
};
const begin = async (more: Partial<HubSet> = {}) => {
  const set = setOf(more);
  const hub = new Hub(set);
  expect(await hub.listen(0)).toBe(true);
  // Port 0 means any free one.
  (hub as { port: number }).port = (hub as unknown as { server: { address(): { port: number } } }).server.address().port;
  open.push(hub);
  return { hub, set };
};
/** Asks like a browser or program would, with headers that `fetch` does not let anyone set. */
const ask = (port: number, path: string, { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array } = {}): Promise<{ status: number; headers: Record<string, unknown>; text: string }> => new Promise((ok, fail) => {
  const q = request({ host: "127.0.0.1", port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers, ...(body !== undefined && { "content-length": String(Buffer.byteLength(body)) }) } }, (a) => {
    const parts: Buffer[] = [];
    a.on("data", (d: Buffer) => { parts.push(d); if ((a.headers["content-type"] ?? "").includes("event-stream")) { a.destroy(); ok({ status: a.statusCode!, headers: a.headers, text: String(Buffer.concat(parts)) }); } });
    a.on("end", () => ok({ status: a.statusCode!, headers: a.headers, text: String(Buffer.concat(parts)) }));
  });
  q.on("error", fail);
  q.end(body);
});
/** A page that does what `work` says. */
const page = async (port: number, key: string, origin: string, work: (run: Extract<News, { type: "run" }>, post: (path: string, body: Blob | string) => Promise<Response>) => Promise<void> | void) => {
  const headers = { origin, authorization: `Bearer ${key}` };
  const post = (path: string, body: Blob | string) => fetch(`http://127.0.0.1:${port}/limber/${path}`, { method: "POST", headers, body });
  const stop = new AbortController();
  const news: News[] = [];
  const events = await fetch(`http://127.0.0.1:${port}/limber/events?page=p`, { headers, signal: stop.signal });
  expect(events.status).toBe(200);
  const over = listen(events.body!, (n) => { news.push(n); if (n.type === "run") void work(n, post); }).catch(() => {});
  return { news, leave: () => stop.abort(), over };
};
const job = (name: string, more: Partial<Job> = {}): Job => ({ name, settings: {}, by: "Test", files: [], ...more });

describe("the meeting point", () => {
  it("answers only its own address, so no website can borrow its name", async () => {
    const { hub } = await begin();
    expect((await ask(hub.port, "/")).status).toBe(200);
    for (const host of ["evil.example", `evil.example:${hub.port}`, "127.0.0.1", `127.0.0.1:${hub.port + 1}`]) expect((await ask(hub.port, "/limber/hello", { headers: { host } })).status, host).toBe(403);
  });
  it("answers only websites it knows", async () => {
    const { hub } = await begin();
    const from = (origin: string) => ask(hub.port, "/limber/hello?nonce=1", { headers: { origin } });
    expect((await from("https://evil.example")).status).toBe(403);
    expect((await from("null")).status).toBe(403);
    const known = await from(SITE);
    expect([known.status, known.headers["access-control-allow-origin"]]).toEqual([200, SITE]);
  });
  it("knows the desktop app, which is no AI app itself", async () => {
    const { hub, set } = await begin();
    const key = `Bearer ${set.home.key(`page ${DESKTOP}`)}`;
    expect((await ask(hub.port, "/limber/stage", { headers: { origin: DESKTOP, authorization: key } })).status).toBe(404);
    expect((await ask(hub.port, "/limber/stage", { headers: { origin: DESKTOP, authorization: `Bearer ${set.home.key(`page ${SITE}`)}` } })).status).toBe(401);
    // It waits here for work without being counted among the AI apps, as an AI app's program is.
    const stay = (word: string) => fetch(`http://127.0.0.1:${hub.port}/limber/stay?${word}`, { headers: { authorization: `Bearer ${set.home.key("program")}` } });
    const [quiet, loud] = [await stay("quiet=1"), await stay("by=Cursor")];
    const { news, leave } = await page(hub.port, set.home.key(`page ${DESKTOP}`), DESKTOP, () => {});
    await expect.poll(() => news[0]).toMatchObject({ type: "hello", apps: ["Cursor"] });
    leave();
    await Promise.all([quiet.body!.cancel(), loud.body!.cancel()]);
  });
  it("proves itself for its own port only, so nobody can pass its answer on as their own", async () => {
    const { hub, set } = await begin();
    const said = JSON.parse((await ask(hub.port, "/limber/hello?as=program&nonce=abc")).text) as { proof: string };
    expect(said.proof).toBe(set.home.proof(set.home.key("program"), helloWord(hub.port, "abc")));
    expect(said.proof).not.toBe(set.home.proof(set.home.key("program"), helloWord(5191, "abc")));
  });
  it("gives nothing without the right key", async () => {
    const { hub, set } = await begin();
    const other = `Bearer ${set.home.key("page https://evil.example")}`;
    for (const path of ["events?page=x", "shelf?table=motions&id=a", "stage", "file?run=x&n=0"]) {
      expect((await ask(hub.port, `/limber/${path}`)).status, path).toBe(401);
      expect((await ask(hub.port, `/limber/${path}`, { headers: { origin: SITE, authorization: other } })).status, path).toBe(401);
    }
    // The key of one website is no use to another, and a page's key opens nothing meant for programs.
    const own = `Bearer ${set.home.key(`page ${SITE}`)}`;
    expect((await ask(hub.port, "/limber/stage", { headers: { origin: SITE, authorization: own } })).status).toBe(404);
    expect((await ask(hub.port, "/limber/ask", { method: "POST", headers: { origin: SITE, authorization: own }, body: "{}" })).status).toBe(401);
    expect((await ask(hub.port, "/limber/ask", { method: "POST", headers: { origin: SITE, authorization: `Bearer ${set.home.key("program")}` }, body: "{}" })).status).toBe(401);
  });
  it("lets only its own page hand out a key, and only after a click there", async () => {
    const { hub, set } = await begin();
    const own = `http://127.0.0.1:${hub.port}`;
    const allow = (origin: string | null, site: string, more = {}) => ask(hub.port, "/limber/allow", { method: "POST", headers: { ...(origin && { origin }), ...more }, body: JSON.stringify({ site }) });
    expect((await allow(SITE, SITE)).status).toBe(403);
    expect((await allow(null, SITE)).status).toBe(403);
    expect((await allow(own, "https://evil.example")).status).toBe(403);
    expect((await allow(own, SITE, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(JSON.parse((await allow(own, SITE)).text)).toEqual({ key: set.home.key(`page ${SITE}`) });
    expect((await ask(hub.port, "/limber/key", { method: "POST", headers: { origin: SITE } })).status).toBe(403);
  });
  it("shows the Allow page where no other page can hide or press it", async () => {
    const { hub } = await begin();
    const good = await ask(hub.port, `/limber/allow?site=${encodeURIComponent(SITE)}`);
    expect(good.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(good.text).toContain("Allow");
    const bad = await ask(hub.port, `/limber/allow?site=${encodeURIComponent("https://evil.example/</script><script>x")}`);
    expect(bad.status).toBe(403);
    expect(bad.text).not.toContain("<script");
  });
  it("serves the app and nothing beside it", async () => {
    const { hub } = await begin();
    const js = await ask(hub.port, "/assets/a.js");
    expect([js.status, js.headers["content-type"]]).toEqual([200, "text/javascript"]);
    expect(js.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(js.headers["content-security-policy"]).toContain("connect-src 'self' blob: data:;");
    for (const path of ["/../outside.txt", "/%2e%2e/outside.txt", "/..%2foutside.txt", "/..%5coutside.txt", "/assets/../../outside.txt", "/%00", "/%E0%A4%A"]) expect([400, 404], path).toContain((await ask(hub.port, path)).status);
  });
  it("answers MCP at an address only to someone with the key, and never to a page", async () => {
    const { hub, set } = await begin({ mcp: async () => new Response("mcp", { status: 200 }) });
    const to = (headers: Record<string, string>) => ask(hub.port, "/mcp", { method: "POST", headers, body: "{}" });
    const authorization = `Bearer ${set.home.key("mcp")}`;
    expect((await to({})).status).toBe(401);
    expect((await to({ authorization, origin: SITE })).status).toBe(401);
    expect((await to({ authorization })).text).toBe("mcp");
  });

  it("hands work to the page and brings back text, pictures and files", async () => {
    const { hub, set } = await begin();
    const at = join(folder(), "in.glb");
    writeFileSync(at, "model");
    const said: string[] = [];
    await page(hub.port, set.home.key(`page ${SITE}`), SITE, async (run, post) => {
      await post("progress", JSON.stringify({ id: run.id, done: 0.5, text: "Half" }));
      const file = await fetch(`http://127.0.0.1:${hub.port}/limber/file?run=${run.id}&n=0`, { headers: { origin: SITE, authorization: `Bearer ${set.home.key(`page ${SITE}`)}` } });
      await post(`answer?run=${run.id}`, pack({ text: `${run.name} by ${run.by}: ${await file.text()}`, pictures: 1, files: ["a.fbx"] }, [new Blob(["picture"]), new Blob(["file"])]));
    });
    const r = await hub.run(job("export", { files: [{ path: "in.glb", at, size: 5 }], progress: (done, text) => said.push(`${done} ${text}`) }));
    expect(r.text).toBe("export by Test: model");
    expect([String(Buffer.from(r.pictures[0]!)), r.files[0]!.name, String(Buffer.from(r.files[0]!.data))]).toEqual(["picture", "a.fbx", "file"]);
    expect(said).toEqual(["0.5 Half"]);
  });
  it("does one thing at a time, in order, also after one that failed", async () => {
    const { hub, set } = await begin();
    const order: string[] = [];
    await page(hub.port, set.home.key(`page ${SITE}`), SITE, async (run, post) => {
      order.push(`begin ${run.name}`);
      await post("progress", JSON.stringify({ id: run.id, done: 0, text: "" }));
      await new Promise((ok) => setTimeout(ok, 20));
      order.push(`end ${run.name}`);
      await post(`answer?run=${run.id}`, pack({ text: run.name, failed: run.name === "b", pictures: 0, files: [] }));
    });
    const all = await Promise.all(["a", "b", "c"].map((n) => hub.run(job(n))));
    expect(order).toEqual(["begin a", "end a", "begin b", "end b", "begin c", "end c"]);
    expect(all.map((r) => r.failed)).toEqual([false, true, false]);
  });
  it("tells the page to stop when the AI app gives up, and ignores a late answer", async () => {
    const { hub, set } = await begin();
    const stop = new AbortController();
    let late: Promise<Response> | null = null;
    const p = await page(hub.port, set.home.key(`page ${SITE}`), SITE, async (run, post) => {
      await post("progress", JSON.stringify({ id: run.id, done: 0, text: "" }));
      if (run.name === "next") { await post(`answer?run=${run.id}`, pack({ text: "next", pictures: 0, files: [] })); return; }
      stop.abort();
      while (!p.news.some((n) => n.type === "stop")) await new Promise((ok) => setTimeout(ok, 5));
      await post(`answer?run=${run.id}`, pack({ text: "It was stopped.", failed: true, pictures: 0, files: [] }));
      late = post(`answer?run=${run.id}`, pack({ text: "too late", pictures: 0, files: [] }));
    });
    expect(await hub.run(job("long", { signal: stop.signal }))).toMatchObject({ text: "It was stopped.", failed: true });
    expect((await hub.run(job("next"))).text).toBe("next");
    expect((await late!).status).toBe(410);
  });
  it("does not leave an AI app waiting for a page that was closed", async () => {
    const { hub, set } = await begin();
    const p = await page(hub.port, set.home.key(`page ${SITE}`), SITE, async (run, post) => { await post("progress", JSON.stringify({ id: run.id, done: 0, text: "" })); p.leave(); });
    await expect(hub.run(job("long"))).rejects.toThrow(/closed or loaded again/);
  });
  it("tells other pages what one of them kept", async () => {
    const { hub, set } = await begin();
    const key = set.home.key(`page ${SITE}`);
    const p = await page(hub.port, key, SITE, () => {});
    const put = (at: number) => ask(hub.port, `/limber/shelf?table=motions&id=a&at=${at}&page=other`, { method: "PUT", headers: { origin: SITE, authorization: `Bearer ${key}` }, body: "row" });
    expect(JSON.parse((await put(3)).text)).toEqual({ kept: true });
    expect(JSON.parse((await put(2)).text)).toEqual({ kept: false });
    await new Promise((ok) => setTimeout(ok, 30));
    expect(p.news.filter((n) => n.type === "shelf")).toEqual([{ type: "shelf", mark: { table: "motions", id: "a", at: 3 } }]);
  });
  it("lets a second AI app work through the first, and take over from it", async () => {
    const set = setOf();
    const [first, second] = [new Line(set), new Line(set)];
    open.push(first, second);
    const hub = await first.open() as Hub;
    expect(hub).toBeInstanceOf(Hub);
    second.called("Cursor");
    expect(await second.open()).not.toBeInstanceOf(Hub);
    const big = new Uint8Array(3_000_000).map((_, i) => i % 251);
    const key = set.home.key(`page ${SITE}`);
    const answer = async (run: Extract<News, { type: "run" }>, post: (path: string, body: Blob | string) => Promise<Response>) => {
      await post("progress", JSON.stringify({ id: run.id, done: 0.2, text: "Working" }));
      await post(`answer?run=${run.id}`, pack({ text: `${run.by}\nin two lines`, pictures: 1, files: ["big.glb"] }, [new Blob(["pic"]), new Blob([big])]));
    };
    const p = await page(hub.port, key, SITE, answer);
    const said: string[] = [];
    const r = await second.run(job("export", { by: "Cursor", progress: (_, text) => said.push(text) }));
    expect([r.text, said, String(Buffer.from(r.pictures[0]!)), Buffer.compare(Buffer.from(r.files[0]!.data), Buffer.from(big))]).toEqual(["Cursor\nin two lines", ["Working"], "pic", 0]);
    expect(p.news.some((n) => (n.type === "hello" || n.type === "apps") && n.apps.includes("Cursor"))).toBe(true);
    await first.close();
    const now = await second.open();
    const next = now instanceof Hub ? now : await new Promise<Hub>((ok, fail) => setTimeout(() => void second.open().then((h) => (h instanceof Hub ? ok(h) : fail(new Error("Nobody took over.")))), 900));
    await page(next.port, key, SITE, answer);
    expect((await second.run(job("export", { by: "Cursor" }))).text).toContain("Cursor");
  });
});
