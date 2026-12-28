/*
 * Builds the desktop app.
 *   node tools/desktop.mjs              only the app's own files, for starting it from here
 *   node tools/desktop.mjs start        the same, and starts it
 *   node tools/desktop.mjs installer    what people download, for the computer it runs on, into release/:
 *                                       Limber-Setup.exe, Limber-mac-*.dmg, or Limber-linux-*.AppImage and .deb
 * Each is made on a computer of its own kind, as GitHub's are.
 * What the installer needs is in desktop/package.json: run `npm ci` in that folder once.
 * The program for AI apps goes into it as `npm run pack` made it, so run that before.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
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
writeFileSync(join(app, "package.json"), `${JSON.stringify({ name: "limber", productName: "Limber", version, private: true, type: "module", main: "main.mjs", desktopName: "limber.desktop", description: "Animation studio for 3D characters", author: author, license: own.license, homepage: page }, null, 2)}\n`);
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
  const { build, Platform, Arch } = need("electron-builder");
  const { platform, arch } = process;
  const [name, to, kinds] = platform === "win32" ? ["Limber-Setup", Platform.WINDOWS, ["nsis"]] : platform === "darwin" ? [`Limber-mac-${arch === "arm64" ? "apple-silicon" : "intel"}`, Platform.MAC, ["dmg"]] : [`Limber-linux-${arch}`, Platform.LINUX, ["AppImage", "deb"]];
  // The maker leaves the signature out for a pull request, to guard a certificate. Ours needs none, and an app without it would fail its tests.
  process.env.CSC_FOR_PULL_REQUEST = "true";
  const artifactName = `${name}.\${ext}`;
  const files = await build({
    targets: to.createTarget(kinds, Arch[arch]), projectDir: at("desktop"), publish: "never",
    config: {
      appId: "dev.habibullah.limber", productName: "Limber", copyright: `© ${author}`, electronVersion: need("electron/package.json").version,
      directories: { app, output: at("release/made"), buildResources: at("desktop") },
      files: ["main.mjs", "preload.cjs", "icon.png", "package.json"], asar: true, npmRebuild: false, nodeGypRebuild: false,
      extraResources: [{ from: ai, to: "ai" }], electronLanguages: ["en-US"],
      fileAssociations: [{ ext: "limber", name: "Limber project", description: "Limber project", role: "Editor", mimeType: "application/x-limber", ...(platform === "win32" && { icon: at("desktop/file.ico") }) }],
      // Limber looks for new versions by itself. Without this, the maker prepares files for its own way of updating, and fails.
      publish: null,
      win: { icon: at("desktop/icon.ico") },
      nsis: { oneClick: true, perMachine: false, artifactName, createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: "Limber", runAfterFinish: true, deleteAppDataOnUninstall: false, differentialPackage: false },
      // Without a paid certificate, a Mac still wants to see that nothing was changed since the app was made. "-" stands for such a signature.
      mac: { icon: at("desktop/icon.png"), category: "public.app-category.graphics-design", identity: "-", hardenedRuntime: false },
      dmg: { artifactName, title: "Limber", writeUpdateInfo: false },
      linux: { icon: at("desktop/icon.png"), category: "Graphics", executableName: "limber", syncDesktopName: true, synopsis: "Animation studio for 3D characters", maintainer: `${author} <md8-habibullah@users.noreply.github.com>` },
      deb: { artifactName, packageName: "limber" },
      // This newer way of starting an AppImage needs nothing that a fresh Ubuntu or Fedora lacks.
      appImage: { artifactName }, toolsets: { appimage: "1.0.3" },
      // AI apps start this program as plain Node, so that way in stays. The others are shut.
      electronFuses: { runAsNode: true, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true, enableCookieEncryption: false, grantFileProtocolExtraPrivileges: false },
    },
  });
  for (const file of files.filter((f) => /\.(exe|dmg|AppImage|deb)$/.test(f))) {
    cpSync(file, at("release", basename(file)));
    console.log(`release/${basename(file)}  ${(statSync(file).size / 1e6).toFixed(0)} MB, version ${version}`);
  }
}
