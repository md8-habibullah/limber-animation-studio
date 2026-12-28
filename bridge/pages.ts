import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { PORTS } from "./wire";

/* Hands out the files of the built app, to a browser by the hub and to its own window by the desktop app. */

const KIND: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".webp": "image/webp",
  ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
};
/** The app talks to nobody but this computer, whatever a model file holds. The unpacker for KTX2 pictures puts functions together from text, so that is let through. */
export const rules = (more: string): string => `default-src 'self'; script-src 'self' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob: data:${more}; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
/** The desktop app's window reaches the program for AI apps too, which has an address of its own. */
export const HUBS = PORTS.map((p) => ` http://127.0.0.1:${p}`).join("");

export interface PageFile { readonly data: Buffer; readonly type: string; /** Built files carry their content in their names, so only the others can be out of date. */ readonly lasting: boolean }
/** A file of the app by its address, "damaged" for an address that leads out of it, or null when there is none. */
export async function pageFile(app: string, path: string): Promise<PageFile | "damaged" | null> {
  let name: string;
  try { name = normalize(decodeURIComponent(path)); } catch { return "damaged"; }
  if (name.includes("\0") || /(^|[\\/])\.\.([\\/]|$)/.test(name)) return "damaged";
  const file = join(app, name.endsWith("/") || name.endsWith("\\") ? `${name}index.html` : name);
  const data = await readFile(file).catch(() => null);
  return data && { data, type: KIND[extname(file).toLowerCase()] ?? "application/octet-stream", lasting: /[\\/]assets[\\/]/.test(file) };
}
