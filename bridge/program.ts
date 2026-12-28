import { join } from "node:path";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Engine } from "./engine";
import type { Folders } from "./folders";
import type { Guide } from "./guide";
import type { Home } from "./home";
import type { HubSet } from "./hub";
import { Line } from "./line";
import { Shelf } from "./shelf";
import { makeServer, type ToolSet } from "./tools";

/* Puts the parts of the program together. AI apps start it on its own, and the desktop app has it inside. */

export interface ProgramSet {
  readonly home: Home;
  readonly folders: Folders;
  readonly guide: Guide;
  readonly version: string;
  /** The path of the program that AI apps start. */
  readonly program: string;
  /** The folder with the built app, or null when there is none to serve. */
  readonly app: string | null;
  readonly simple?: boolean;
  /** Milliseconds the hidden Limber stays without work. */
  readonly rest?: number;
  /** Set when nobody asks through this copy, because the desktop app has it only for others. */
  readonly quiet?: boolean;
  readonly say: (text: string) => void;
}
export interface Program { readonly line: Line; readonly tools: ToolSet }

export function makeProgram({ home, folders, guide, version, program, app, simple = false, rest = 5 * 60_000, quiet = false, say }: ProgramSet): Program {
  let tools: ToolSet | null = null;
  const handler = createMcpHandler(() => makeServer(tools!), { legacy: "stateless", onerror: (e) => say(e.message) });
  const set: HubSet = {
    home, version, folders: folders.all, program, say, shelf: new Shelf(join(home.folder, "shelf")), engine: new Engine(join(home.folder, "browser"), rest, say), app, mcp: (request) => handler.fetch(request),
  };
  const line = quiet ? new Line(set, null) : new Line(set);
  tools = { runner: line, folders, guide, version, simple };
  return { line, tools };
}
