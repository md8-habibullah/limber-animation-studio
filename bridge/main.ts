import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { Engine } from "./engine";
import { Folders } from "./folders";
import { Guide } from "./guide";
import { Home, homeOf } from "./home";
import type { HubSet } from "./hub";
import { Line } from "./line";
import { Shelf } from "./shelf";
import { makeServer, type ToolSet } from "./tools";

/* The program AI apps start. It speaks MCP over its standard input and output. */

const HELP = `Limber's program for AI apps

  node limber.mjs            Speaks MCP over standard input and output. AI apps start it this way.
  node limber.mjs open       Opens Limber in your browser and stays, so AI apps can join.
  node limber.mjs serve      Stays without opening anything, and shows an address for apps that need one.

  --folder <paths>           Folders AI apps may read and write in. The first is where new files go.
                             Without it: the folder Limber in your home folder.
  --overwrite                Lets a new file replace one with the same name. Otherwise it gets a number.
  --simple                   Fewer and simpler tools, for small models that run on your own computer.
  --rest <minutes>           How long the hidden Limber stays without work. 5 if left out.
  --version, --help

  LIMBER_BROWSER             Path of the browser that runs Limber hidden. Otherwise Edge, Chrome, Brave or Chromium is found.
  LIMBER_HOME                Limber's own folder. Otherwise %APPDATA%\\Limber on Windows, and ~/.limber elsewhere.`;

export interface Asked { command: "mcp" | "open" | "serve" | "help" | "version"; folders: string[]; overwrite: boolean | null; simple: boolean; rest: number }
export function readArguments(all: readonly string[]): Asked {
  const asked: Asked = { command: "mcp", folders: [], overwrite: null, simple: false, rest: 5 };
  // AI apps fill in "true" and "false", or leave their own placeholder when nothing was chosen.
  const yes = (word: string | undefined) => (word === "true" || word === "false" ? word === "true" : null);
  for (let i = 0; i < all.length; i++) {
    const [word, own] = all[i]!.split(/=(.*)/s) as [string, string | undefined];
    const values = () => { const out = own !== undefined ? [own] : []; while (i + 1 < all.length && !all[i + 1]!.startsWith("--")) out.push(all[++i]!); return out.filter((v) => v.trim() && !v.startsWith("${")); };
    const flag = () => { if (own !== undefined) return yes(own) ?? false; const next = yes(all[i + 1]); if (next === null) { if (all[i + 1]?.startsWith("${")) { i++; return false; } return true; } i++; return next; };
    switch (word) {
      case "open": case "serve": asked.command = word; break;
      case "--help": case "-h": case "help": asked.command = "help"; break;
      case "--version": case "-v": asked.command = "version"; break;
      case "--folder": case "--folders": asked.folders.push(...values()); break;
      case "--overwrite": asked.overwrite = flag(); break;
      case "--simple": asked.simple = flag(); break;
      case "--rest": { const n = Number(values()[0]); if (!(n > 0)) throw new Error("--rest needs a number of minutes."); asked.rest = n; break; }
      default: throw new Error(`I do not know "${all[i]}". Start with --help to see what can be given.`);
    }
  }
  return asked;
}

async function main(): Promise<void> {
  if (Number(process.versions.node.split(".")[0]) < 22) throw new Error(`This needs Node.js 22 or newer, and yours is ${process.versions.node}. Get the version marked LTS from https://nodejs.org`);
  // Standard output belongs to MCP. One stray line there would break the connection.
  console.log = console.info = console.debug = console.error;
  const here = dirname(fileURLToPath(import.meta.url));
  const beside = (...names: string[]) => names.map((n) => resolve(here, n)).find((p) => existsSync(p)) ?? null;
  const version = (() => { for (const p of ["package.json", "../package.json"]) try { return (JSON.parse(readFileSync(join(here, p), "utf8")) as { version: string }).version; } catch { /* The next one. */ } return "0.0.0"; })();
  const asked = readArguments(process.argv.slice(2));
  if (asked.command === "help" || asked.command === "version") { process.stdout.write(`${asked.command === "help" ? HELP : version}\n`); return; }

  const say = (text: string) => { process.stderr.write(`Limber: ${text}\n`); };
  const home = new Home(homeOf());
  const chosen = [...asked.folders, ...(home.settings.folders ?? [])];
  const folders = new Folders(chosen.length ? chosen : ["~/Limber"], asked.overwrite ?? home.settings.overwrite ?? false);
  const page = beside("app", "../dist");
  let tools: ToolSet | null = null;
  const handler = createMcpHandler(() => makeServer(tools!), { legacy: "stateless", onerror: (e) => say(e.message) });
  const set: HubSet = {
    home, version, folders: folders.all, program: fileURLToPath(import.meta.url), say, shelf: new Shelf(join(home.folder, "shelf")), engine: new Engine(join(home.folder, "browser"), asked.rest * 60_000, say),
    app: page && existsSync(join(page, "index.html")) ? page : null, mcp: (request) => handler.fetch(request),
  };
  const line = new Line(set);
  tools = { runner: line, folders, guide: new Guide(beside("skills/limber", "../skills/limber")), version, simple: asked.simple };

  let ending = false;
  const end = async (code = 0) => {
    if (ending) return;
    ending = true;
    setTimeout(() => process.exit(code), 6000).unref();
    await line.close().catch(() => {});
    process.exit(code);
  };
  process.on("SIGINT", () => void end());
  process.on("SIGTERM", () => void end());
  if (process.platform !== "win32") process.on("SIGHUP", () => void end());

  if (asked.command === "mcp") {
    serveStdio(() => makeServer(tools!), { onerror: (e) => say(e.message) });
    // The AI app closes this stream when it is done with us.
    process.stdin.on("end", () => void end());
    process.stdin.on("close", () => void end());
    process.stdout.on("error", () => void end());
  }
  if (asked.command === "mcp") { await line.open().catch((e: Error) => say(e.message)); return; }
  const hub = await line.open();
  if (asked.command === "open") say(await line.show());
  if (asked.command === "serve") {
    const address = `http://127.0.0.1:${hub.port}`;
    process.stdout.write(`Limber: ${address}/\nFor AI apps that connect to an address:\n  Address: ${address}/mcp\n  Header:  Authorization: Bearer ${home.key("mcp")}\nKeep this key to yourself. Stop with Ctrl+C.\n`);
  }
}

if (process.argv[1] && import.meta.url.endsWith("limber.mjs")) main().catch((error: unknown) => { process.stderr.write(`Limber: ${error instanceof Error ? error.message : String(error)}\n`); process.exit(1); });
