/*
 * Installs what people download for Linux and Mac, as a person would, uses it and removes it again.
 * Only for a computer that is thrown away afterwards, such as GitHub's.
 *   node tools/try-package.mjs           the files that `node tools/desktop.mjs installer` made
 *   node tools/try-package.mjs intel     the Intel app on a Mac with an Apple chip, which can run it too. GitHub's
 *                                        Intel Macs have no 3D at all, not even drawn by the processor.
 * The Windows installer has a test of its own, try-installer.mjs.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.CI || process.platform === "win32") { console.error("This installs and removes programs, so it runs only on GitHub's Linux and Mac computers."); process.exit(1); }
const root = resolve(fileURLToPath(import.meta.url), "../..");
const place = mkdtempSync(join(tmpdir(), "limber-package-"));
const began = Date.now();
let wrong = 0;
const check = (what, good, seen = "") => { if (!good) wrong++; console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(6)} s  ${good ? "ok   " : "WRONG"} ${what}${good ? "" : `\n          ${String(seen).slice(0, 1500)}`}`); return good; };
const run = (program, ...args) => { const r = spawnSync(program, args, { encoding: "utf8", timeout: 240_000 }); return { good: r.status === 0, said: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ?? ""}`.trim() }; };
const use = (what, program, more = {}) => { const r = spawnSync(process.execPath, [join(root, "tools/try-desktop.mjs"), program], { stdio: "inherit", timeout: 420_000 * (Number(process.env.LIMBER_PATIENCE) || 1), env: { ...process.env, ...more } }); check(what, r.status === 0, r.status ?? r.signal); };

if (process.platform === "linux") {
  const name = join(root, `release/Limber-linux-${process.arch}`);
  let r = run("sudo", "apt-get", "-o", "Acquire::Retries=3", "-o", "Acquire::http::Timeout=15", "install", "-y", "--no-install-recommends", `${name}.deb`);
  if (check("the .deb installs, with what it needs", r.good && existsSync("/opt/Limber/limber"), r.said.slice(-1500))) {
    check("it can be started by its name", run("which", "limber").good);
    const entry = readFileSync("/usr/share/applications/limber.desktop", "utf8");
    check("it is among the programs, for .limber files", /^Name=Limber$/m.test(entry) && /^MimeType=.*application\/x-limber/m.test(entry) && /%[UFuf]/.test(entry), entry);
    writeFileSync(join(place, "a.limber"), "x");
    check("the computer knows .limber files", run("grep", "-r", "x-limber", "/usr/share/mime/globs2").good);
    use("works as installed", "/opt/Limber/limber");
    r = run("sudo", "apt-get", "remove", "-y", "limber");
    check("the .deb removes itself", r.good && !existsSync("/opt/Limber/limber") && !existsSync("/usr/share/applications/limber.desktop"), r.said);
  }
  chmodSync(`${name}.AppImage`, 0o755);
  use("the AppImage works without being installed", `${name}.AppImage`);
} else {
  const kind = process.argv[2] ?? (process.arch === "arm64" ? "apple-silicon" : "intel");
  const image = join(root, `release/Limber-mac-${kind}.dmg`);
  const at = join(place, "image");
  const own = "/Applications/Limber.app";
  let r = run("hdiutil", "attach", image, "-nobrowse", "-readonly", "-mountpoint", at);
  if (check("the disk image opens, with Limber and the way to Applications in it", r.good && existsSync(join(at, "Limber.app")) && existsSync(join(at, "Applications")), r.said)) {
    r = run("cp", "-R", join(at, "Limber.app"), own);
    check("it is dragged to Applications", r.good, r.said);
    run("hdiutil", "detach", at);
    r = run("codesign", "--verify", "--deep", "--strict", "--verbose=2", own);
    check("a Mac sees that nothing in it was changed", r.good, r.said);
    r = run("lipo", "-archs", join(own, "Contents/MacOS/Limber"));
    check(`it is made for a Mac with an ${kind === "intel" ? "Intel" : "Apple"} chip`, r.said === (kind === "intel" ? "x86_64" : "arm64"), r.said);
    r = run("plutil", "-convert", "json", "-o", "-", join(own, "Contents/Info.plist"));
    check("it opens .limber files", /"limber"/.test(r.said), r.said);
    // What a Mac thinks of an app without a paid certificate. It says no at first, and must not call it damaged.
    run("xattr", "-w", "com.apple.quarantine", "0081;00000000;Safari;", own);
    r = run("spctl", "--assess", "--type", "execute", "--verbose=4", own);
    check("a Mac does not call it damaged", !/damaged|invalid signature|modified|sealed resource/i.test(r.said), r.said);
    console.log(`          ${r.said.split("\n").join(" | ")}`);
    run("xattr", "-dr", "com.apple.quarantine", own);
    const program = join(own, "Contents/MacOS/Limber");
    // The first start of an Intel app on an Apple chip takes a while, because the Mac translates all of it.
    r = spawnSync(program, ["-p", "process.arch"], { encoding: "utf8", timeout: 240_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    check("its program for AI apps can run", r.stdout?.trim() === (kind === "intel" ? "x64" : "arm64"), `${r.stdout}${r.stderr}${r.error ?? ""}`);
    use("works as installed", program, process.arch === "x64" ? { LIMBER_FLAT: "1" } : {});
    r = run("rm", "-r", own);
    check("it is removed", r.good && !existsSync(own), r.said);
  }
}
console.log(wrong ? `${wrong} wrong` : "All good");
process.exit(wrong ? 1 : 0);
