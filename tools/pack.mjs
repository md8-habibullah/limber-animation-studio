/*
 * Builds the app and the program for AI apps, and packs them into the files people download:
 *   release/limber.mcpb       an extension for the Claude desktop app
 *   release/limber-ai.zip     the same program for every other AI app
 *   release/limber-skill.zip  the written guides alone, for AI apps that take skills
 * The packed program is started once from its own folder, so what is packed is known to run.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { zipSync } from "fflate";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
const at = (...names) => join(root, ...names);
const own = JSON.parse(readFileSync(at("package.json"), "utf8"));
const page = own.homepage.replace(/#.*$/, "");
/** The name without the address behind it. */
const author = own.author.replace(/ \(.*$/, "");

for (const more of [[], ["-c", "vite.bridge.ts"]]) {
  const made = spawnSync(process.execPath, [at("node_modules/vite/bin/vite.js"), "build", "--logLevel", "error", ...more], { cwd: root, stdio: "inherit" });
  if (made.status) process.exit(made.status);
}

const release = at("release");
const folder = join(release, "limber-ai");
rmSync(release, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
cpSync(at("dist-bridge/limber.mjs"), join(folder, "limber.mjs"));
cpSync(at("dist"), join(folder, "app"), { recursive: true });
cpSync(at("skills"), join(folder, "skills"), { recursive: true });
cpSync(at("bridge/licenses.txt"), join(folder, "licenses.txt"));
cpSync(at("LICENSE"), join(folder, "LICENSE"));
writeFileSync(join(folder, "package.json"), `${JSON.stringify({ name: "limber-ai", version: own.version, private: true, type: "module", license: own.license, homepage: own.homepage, engines: { node: ">=22" } }, null, 2)}\n`);
writeFileSync(join(folder, "README.txt"), [
  `Limber ${own.version} for AI apps`, "",
  "This folder lets an AI app, such as Claude Code, ChatGPT, Cursor or Antigravity,",
  "work in Limber: bring in characters, pose them, look at the result and export it.", "",
  "1. Install Node.js 22 or newer from https://nodejs.org (the version marked LTS).",
  "2. Put this folder in a place where it can stay.",
  "3. Tell your AI app to start this program:   node <this folder>/limber.mjs", "",
  "The exact steps for each AI app, ready to copy:",
  "  in Limber itself, behind the AI button at the top, and at",
  `  ${page}/blob/main/docs/manual/ai.md`, "",
  "To open Limber by hand, without an AI:   node limber.mjs open", "",
  "Limber is free, also for paid work. See LICENSE and licenses.txt.", "",
].join("\r\n"));

/** Starts the packed program the way an AI app does, and asks for its tools. */
async function toolsOf(program) {
  const home = mkdtempSync(join(tmpdir(), "limber-pack-"));
  const client = new Client({ name: "limber-pack", version: own.version });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [program, "--folder", join(home, "files")], env: { ...process.env, LIMBER_HOME: join(home, "own") }, cwd: home, stderr: "inherit" }));
    const { version } = client.getServerVersion();
    if (version !== own.version) throw new Error(`The packed program says it is ${version}, and package.json says ${own.version}.`);
    const guide = await client.callTool({ name: "how_to", arguments: { topic: "engines" } });
    if (guide.isError) throw new Error(`The packed program does not find its guides: ${guide.content[0].text}`);
    const files = await client.callTool({ name: "list_files", arguments: {} });
    if (files.isError) throw new Error(files.content[0].text);
    return (await client.listTools()).tools;
  } finally {
    await client.close().catch(() => {});
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
const tools = await toolsOf(join(folder, "limber.mjs"));

const manifest = {
  manifest_version: "0.3",
  name: "limber",
  display_name: "Limber",
  version: own.version,
  description: "Animate 3D characters: import, rig, pose, reshape, look at the result, and export for engines and 3D programs.",
  long_description: "Limber is a free animation studio for 3D characters. With this extension Claude can work in it: bring in a character from FBX, GLB, VRM, a ZIP and more, give it a skeleton if it has none, choose and reshape one of 85 animations or pose a new one, look at the result in pictures, and export it for Unity, Unreal, Godot, Blender, Maya or the web.\n\nIt runs on this computer. Claude can work in the open app, where you see each change and can stop or undo it, or by itself while the app is closed. For that it needs Edge, Chrome, Brave or Chromium on this computer. It reads and writes files only in the folders you choose.",
  author: { name: author },
  repository: { type: "git", url: `${page}.git` },
  homepage: page,
  documentation: `${page}/blob/main/docs/manual/ai.md`,
  support: own.bugs,
  icon: "icon.png",
  server: { type: "node", entry_point: "limber.mjs", mcp_config: { command: "node", args: ["${__dirname}/limber.mjs", "--folder", "${user_config.folders}", "--overwrite", "${user_config.overwrite}"], env: {} } },
  tools: tools.map((t) => ({ name: t.name, description: t.title ?? t.name })),
  keywords: ["animation", "3d", "character", "rigging", "fbx", "glb", "vrm", "bvh", "unity", "unreal", "godot", "blender"],
  license: own.license,
  privacy_policies: [`${page}/blob/main/PRIVACY.md`],
  compatibility: { platforms: ["win32", "darwin", "linux"], runtimes: { node: ">=22.0.0" } },
  user_config: {
    folders: { type: "directory", title: "Folders for your files", description: "Limber reads and writes files only in these folders. New files go into the first one. If you choose none, it uses a folder called Limber in your home folder.", multiple: true, required: false },
    overwrite: { type: "boolean", title: "Replace files that exist", description: "Off: a new file with a name that is taken gets a number. On: it replaces the old one.", required: false, default: false },
  },
};

writeFileSync(join(release, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
const filesIn = (from) => readdirSync(from, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort();
/** Files that are packed already are only stored. The time is fixed, so the same files make the same pack. */
const zip = (files) => zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, [data, { level: /\.(woff2|png|jpg|webp)$/.test(name) ? 0 : 9, mtime: new Date(2020, 0, 1) }]])));
const gather = (from, under = "") => Object.fromEntries(filesIn(from).map((f) => [under + relative(from, f).split(sep).join("/"), new Uint8Array(readFileSync(f))]));
const packed = gather(folder);
const { "README.txt": _, ...inside } = packed;
const text = (s) => new TextEncoder().encode(s);
for (const [name, files] of Object.entries({
  "limber.mcpb": { "manifest.json": text(`${JSON.stringify(manifest, null, 2)}\n`), "icon.png": new Uint8Array(readFileSync(at("bridge/icon.png"))), ...inside },
  "limber-ai.zip": packed,
  "limber-skill.zip": gather(at("skills/limber"), "limber/"),
})) {
  writeFileSync(join(release, name), zip(files));
  console.log(`release/${name}  ${(statSync(join(release, name)).size / 1e6).toFixed(1)} MB, ${Object.keys(files).length} files`);
}
console.log(`${tools.length} tools, version ${own.version}`);
