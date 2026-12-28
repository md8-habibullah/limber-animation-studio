// Writes the files Limber gives out for each program into a folder, for the checks beside this file.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";

const folder = resolve(process.argv[2] ?? "engine-files");
mkdirSync(folder, { recursive: true });
const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom", optimizeDeps: { noDiscovery: true }, logLevel: "error" });
let wrong;
try { wrong = await (await server.ssrLoadModule("/tools/engines/make.ts")).make(folder); } finally { await server.close(); }
if (wrong.length) { console.error(wrong.join("\n")); process.exit(1); }
console.log(`The files are in ${folder}.`);
process.exit(0);
