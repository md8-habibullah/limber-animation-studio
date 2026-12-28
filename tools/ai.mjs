/*
 * Uses the packed program the way AI apps do, with a real browser: node tools/ai.mjs [path of limber.mjs]
 * Run tools/pack.mjs before. LIMBER_BROWSER names the browser, or the program finds one itself.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { zipSync } from "fflate";
import { changed, mannequin, withoutBones } from "./samples.mjs";

const program = resolve(process.argv[2] ?? join(fileURLToPath(import.meta.url), "../../release/limber-ai/limber.mjs"));
const place = mkdtempSync(join(tmpdir(), "limber-ai-"));
const [files, home, secret] = ["files", "own", "secret"].map((n) => join(place, n));
for (const f of [files, secret]) mkdirSync(f);
const tool = join(homedir(), ".local/bin/brave-tool");
const env = { ...process.env, LIMBER_HOME: home, LIMBER_SHOW: process.execPath, ...(!process.env.LIMBER_BROWSER && existsSync(tool) && { LIMBER_BROWSER: tool }) };
const began = Date.now();
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

let wrong = 0;
const check = (what, good, seen = "") => { if (!good) wrong++; console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(5)} s  ${good ? "ok   " : "WRONG"} ${what}${good ? "" : `\n         ${String(seen).slice(0, 900)}`}`); };
/** Browsers that run in Limber's own folder. */
function hidden() {
  const mark = join(home, "browser");
  if (process.platform === "linux") return readdirSync("/proc").filter((p) => /^\d+$/.test(p) && (() => { try { return readFileSync(`/proc/${p}/cmdline`, "utf8").includes(mark); } catch { return false; } })()).length;
  if (process.platform === "win32") return Number(execFileSync("powershell", ["-NoProfile", "-Command", "@(Get-CimInstance Win32_Process | Where-Object { $_.Name -ne 'powershell.exe' -and $_.CommandLine -and $_.CommandLine.Contains($env:LIMBER_MARK) }).Count"], { env: { ...process.env, LIMBER_MARK: mark } }).toString());
  return execFileSync("ps", ["-axo", "command"]).toString().split("\n").filter((l) => l.includes(mark)).length;
}
const none = async (seconds = 8) => { for (let i = 0; i < seconds * 2; i++) { if (!hidden()) return true; await wait(500); } return false; };

async function start(name) {
  const transport = new StdioClientTransport({ command: process.execPath, args: [program, "--folder", files], env, stderr: process.env.LIMBER_LOUD ? "inherit" : "ignore" });
  const client = new Client({ name, version: "1" });
  await client.connect(transport);
  return { client, pid: transport.pid, call: caller(client) };
}
const caller = (client) => async (tool, args = {}, signal) => {
  const { content, isError } = await client.callTool({ name: tool, arguments: args }, { timeout: 300_000, signal });
  return { text: content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), pictures: content.filter((c) => c.type === "image").map((c) => Buffer.from(c.data, "base64")), failed: Boolean(isError) };
};
const isJpeg = (b) => b?.[0] === 0xff && b[1] === 0xd8 && b.length > 3000;
const begins = (name, word) => { const b = existsSync(join(files, name)) ? readFileSync(join(files, name)) : Buffer.alloc(0); return b.length > 1000 && b.subarray(0, 80).toString("latin1").includes(word); };

writeFileSync(join(files, "hero.zip"), zipSync({ "Pack/Hero.glb": new Uint8Array(mannequin()), "Pack/read me.txt": new TextEncoder().encode("CC0") }));
writeFileSync(join(files, "statue.glb"), mannequin(withoutBones));
writeFileSync(join(secret, "other.glb"), mannequin());

try {
  const a = await start("claude-code");
  const { tools } = await a.client.listTools();
  check("lists its tools", tools.length > 20 && tools.every((t) => t.description && t.inputSchema), tools.length);
  let r = await a.call("how_to", { topic: "engines" });
  check("has its guides", r.text.includes("Unreal"), r.text);
  r = await a.call("list_files");
  check("sees the files", r.text.includes("hero.zip"), r.text);

  // A walk on a character of one's own, made tired, looked at and exported.
  r = await a.call("import_files", { files: ["hero.zip"] });
  check("brings in a character from a ZIP", /Character "Hero" is in/.test(r.text), r.text);
  r = await a.call("open_animation", { animation: "Walk_Loop" });
  check("puts a walk on it", /Hero with "Walk"/.test(r.text), r.text);
  await a.call("reshape", { manner: "tired" });
  await a.call("add_weight", { stop_sliding: true, close_loop: true });
  r = await a.call("measure");
  check("makes it tired, with feet that stay", /No faults found/.test(r.text), r.text);
  r = await a.call("take_picture", { count: 4 });
  check("takes a picture", isJpeg(r.pictures[0]), r.text);
  r = await a.call("pose", { name: "look up", whole: true, keys: [{ frame: 0, parts: [{ part: "head", forward: -20 }] }] });
  check("poses the head", !r.failed, r.text);
  r = await a.call("undo");
  check("takes that back", !r.failed && !/look up/.test((await a.call("get_state")).text.split("Undo")[0]), r.text);
  for (const [format, word] of [["fbx", "Kaydara FBX Binary"], ["glb", "glTF"], ["webm", "webm"]]) {
    r = await a.call("export", { format, file: "tired walk", ...(format === "webm" && { width: 320 }) });
    check(`exports ${format}`, !r.failed && begins(`tired walk.${format}`, word), r.text);
  }
  r = await a.call("export", { for: "godot", helper: true, file: "game/tired walk" });
  check("exports a folder for Godot, set up", !r.failed && existsSync(join(files, "game", "tired walk", "limber.json")) && existsSync(join(files, "game", "tired walk", "limber_godot.gd")) && /named as in godot|1\. /.test(r.text), r.text);
  r = await a.call("export", { format: "fbx", file: "tired walk" });
  check("does not write over a file", existsSync(join(files, "tired walk 2.fbx")), r.text);
  r = await a.call("import_files", { files: ["tired walk.fbx"], as: "animations" });
  check("reads its own FBX again", /Kept in My animations/.test(r.text), r.text);

  // A film, read back as an animation. This runs the models that come with the app.
  r = await a.call("run_command", { command: "animate_from_video", settings: { files: ["tired walk.webm"], to: 0.4, name: "Filmed walk" } });
  check("reads the movement out of a film", !r.failed && /"Filmed walk" is on the stage: 1[0-9] frames/.test(r.text), r.text);
  await a.call("undo");

  // A strike with another timing, a fall as asked, and a shot taken again.
  r = await a.call("search", { words: "run" });
  check("finds a jog when asked for a run", /Jog_Fwd_Loop/.test(r.text), r.text);
  r = await a.call("open_animation", { animation: "Punch_Cross" });
  const long = Number(/(\d+) frames/.exec(r.text)?.[1]);
  r = await a.call("reshape", { from: 5, to: 5, hold: 0.5, keep_rest: true });
  check("holds a frame and keeps the rest", r.text.includes(`${long + 15} frames`), r.text);
  r = await a.call("fall", { frame: 12, land: "front", push: 2 });
  check("falls as asked", /lands on its front/.test(r.text), r.text);
  r = await a.call("pose", { name: "Fist", whole: true, keys: [{ frame: 0, parts: [{ part: "hand_r", fingers: "fist" }] }] });
  check("closes a hand", !r.failed, r.text);
  r = await a.call("make_shot", { around: 0, note: "He falls" });
  check("makes a shot", /Shot 1 is on/.test(r.text) && isJpeg(r.pictures[0]), r.text);
  r = await a.call("make_shot", { around: 60, replaces: 1 });
  check("takes it again in its place", /Shot 1 is on the storyboard in the place/.test(r.text), r.text);
  r = await a.call("import_files", { file: "hero.zip" });
  check("gives a second Hero a number", /Character "Hero 2" is in/.test(r.text), r.text);

  // What it must not do.
  r = await a.call("import_files", { files: [join(secret, "other.glb")] });
  check("refuses files outside its folders", r.failed && !/Character/.test(r.text), r.text);
  r = await a.call("export", { format: "glb", file: join(secret, "x.glb") });
  check("writes nothing outside its folders", r.failed && readdirSync(secret).length === 1, r.text);
  r = await a.call("run_command", { command: "delete", settings: { kind: "character", name: "Hero" } });
  check("does not delete without the person", r.failed, r.text);

  // A second AI app at the same time, and a stop in the middle of long work.
  const b = await start("cursor");
  r = await b.call("get_state");
  check("a second AI app sees the same", /Hero/.test(r.text), r.text);
  check("each change has the name of the AI app that made it", /by Claude Code/.test(r.text) && !/An AI app/.test(r.text), r.text);
  const stop = new AbortController();
  setTimeout(() => stop.abort(new Error("stopped")), 700);
  const cut = await b.call("export", { format: "png", file: "cut", width: 1920 }, stop.signal).then(() => "it finished", () => "");
  r = await a.call("measure");
  check("stops in the middle of work, and goes on after", !cut && !r.failed && !existsSync(join(files, "cut.zip")), `${cut} ${r.text}`);

  // An animal of one's own: one from here, with its bones taken out of the file.
  await a.call("make_animal", { animal: "dog" });
  await a.call("export", { format: "glb", file: "dog" });
  writeFileSync(join(files, "Rex.glb"), changed(readFileSync(join(files, "dog.glb")), (json) => { withoutBones(json); delete json.animations; }));
  r = await a.call("import_files", { files: ["Rex.glb"], as: "four_legged_model" });
  check("gives an animal a skeleton, and it walks", /Character "Rex" is in/.test(r.text) && /"Rex walk"/.test(r.text) && isJpeg(r.pictures[0]) && !/not seen clearly/.test(r.text), r.text);

  r = await a.call("import_files", { files: ["statue.glb"] });
  check("gives a statue a skeleton", /Character "statue" is in/.test(r.text) && isJpeg(r.pictures[0]) && !/not look much like/.test(r.text), r.text);

  // The first one holds the browser. When it is killed, the browser must go, and the second takes over.
  await wait(1000);
  process.kill(a.pid, "SIGKILL");
  check("leaves no browser behind when it is killed", await none());
  r = await b.call("get_state");
  check("the second AI app takes over, with nothing lost", /statue/.test(r.text), r.text);
  await b.client.close();
  check("leaves no browser behind when it ends", await none());

  // Over an address, for apps that want one.
  const serve = spawn(process.execPath, [program, "serve", "--simple", "--folder", files], { env, stdio: ["ignore", "pipe", "ignore"] });
  let said = "";
  serve.stdout.on("data", (d) => { said += d; });
  for (let i = 0; i < 100 && !said.includes("Bearer"); i++) await wait(100);
  const [address, key] = [/Address: (\S+)/.exec(said)?.[1], /Bearer (\S+)/.exec(said)?.[1]];
  const bare = await fetch(address, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
  check("answers nobody without the key", bare.status === 401 || bare.status === 403, bare.status);
  const c = new Client({ name: "ollama", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(address), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  check("gives small models fewer tools", (await c.listTools()).tools.length < tools.length);
  r = await caller(c)("open_animation", { animation: "Idle_Loop" });
  check("works over an address", !r.failed, r.text);
  await c.close();
  serve.kill("SIGTERM");
  check("ends when it is told to", await none());
} catch (error) {
  check("no surprise", false, error.stack);
} finally {
  await none(3);
  try { rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.log(`Could not remove ${place}: ${error.message}`); }
}
console.log(wrong ? `${wrong} wrong` : "All good");
process.exit(wrong ? 1 : 0);
