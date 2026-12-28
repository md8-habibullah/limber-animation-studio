/*
 * Builds the desktop app.
 *   node tools/desktop.mjs              only the app's own files, for starting it from here
 *   node tools/desktop.mjs start        the same, and starts it
 *   node tools/desktop.mjs installer    the Windows installer, release/Limber-Setup.exe
 * The installer has to be made on Windows, as GitHub's computers do. Elsewhere its last step needs Wine.
 * What the installer needs is in desktop/package.json: run `npm ci` in that folder once.
 * The program for AI apps goes into it as `npm run pack` made it, so run that before.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
const at = (...names) => join(root, ...names);
const own = JSON.parse(readFileSync(at("package.json"), "utf8"));
const page = own.homepage.replace(/#.*$/, "");
/** The name without the address behind it. */
const author = own.author.replace(/ \(.*$/, "");
/** Tries out an update with a version that does not exist yet. */
const version = process.env.LIMBER_VERSION ?? own.version;
const need = createRequire(at("desktop/package.json"));

if (!existsSync(at("release/limber-ai/limber.mjs"))) { console.error("Run `npm run pack` first."); process.exit(1); }
for (const mode of ["production", "door"]) {
  const made = spawnSync(process.execPath, [at("node_modules/vite/bin/vite.js"), "build", "-c", "vite.desktop.ts", "--mode", mode, "--logLevel", "warn"], { cwd: root, stdio: "inherit" });
  if (made.status) process.exit(made.status);
}
const app = at("dist-desktop");
writeFileSync(join(app, "package.json"), `${JSON.stringify({ name: "limber", productName: "Limber", version, private: true, type: "module", main: "main.mjs", description: "Animation studio for 3D characters", author: author, license: own.license, homepage: page }, null, 2)}\n`);
cpSync(at("desktop/icon.png"), join(app, "icon.png"));
const ai = at("release/desktop/ai");
rmSync(at("release/desktop"), { recursive: true, force: true });
mkdirSync(ai, { recursive: true });
for (const name of ["limber.mjs", "app", "skills", "licenses.txt", "LICENSE", "package.json"]) cpSync(at("release/limber-ai", name), join(ai, name), { recursive: true });
// With these two, the same folder is an extension for the Claude desktop app.
cpSync(at("release/manifest.json"), join(ai, "manifest.json"));
cpSync(at("bridge/icon.png"), join(ai, "icon.png"));

const what = process.argv[2];
if (what === "start") spawn(need("electron"), [app, ...process.argv.slice(3)], { stdio: "inherit" });
if (what === "installer") {
  if (process.platform !== "win32" && spawnSync("wine", ["--version"]).error) { console.error("The installer has to be made on Windows, or with Wine installed. The app itself is ready: node tools/desktop.mjs start"); process.exit(1); }
  const { build, Platform } = need("electron-builder");
  const files = await build({
    targets: Platform.WINDOWS.createTarget("nsis"), projectDir: at("desktop"), publish: "never",
    config: {
      appId: "dev.habibullah.limber", productName: "Limber", copyright: `© ${author}`, electronVersion: need("electron/package.json").version,
      directories: { app, output: at("release/made"), buildResources: at("desktop") },
      files: ["main.mjs", "preload.cjs", "icon.png", "package.json"], asar: true, npmRebuild: false, nodeGypRebuild: false,
      extraResources: [{ from: ai, to: "ai" }], electronLanguages: ["en-US"],
      fileAssociations: [{ ext: "limber", name: "Limber project", description: "Limber project", icon: at("desktop/file.ico") }],
      // Limber looks for new versions by itself. Without this, the maker prepares files for its own way of updating, and fails.
      publish: null,
      win: { icon: at("desktop/icon.ico"), target: [{ target: "nsis", arch: ["x64"] }] },
      nsis: { oneClick: true, perMachine: false, artifactName: "Limber-Setup.${ext}", createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: "Limber", runAfterFinish: true, deleteAppDataOnUninstall: false, differentialPackage: false },
      // AI apps start this program as plain Node, so that way in stays. The others are shut.
      electronFuses: { runAsNode: true, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true, enableCookieEncryption: false, grantFileProtocolExtraPrivileges: false },
    },
  });
  const made = files.find((f) => f.endsWith(".exe"));
  cpSync(made, at("release/Limber-Setup.exe"));
  console.log(`release/Limber-Setup.exe  ${(readFileSync(made).length / 1e6).toFixed(0)} MB, version ${version}`);
}
