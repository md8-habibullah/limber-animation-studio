import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { blenders, glbName } from "../bridge/blender";
import { Folders } from "../bridge/folders";
import { Home, writeWhole } from "../bridge/home";
import { pageFile, rules } from "../bridge/pages";
import { appImage } from "../bridge/engine";
import { fetchInstaller, fileFor, findNewer, later } from "../desktop/update";
import { type Piece, sortFiles } from "../src/core/bundle";

const made: string[] = [];
const folder = () => { const f = mkdtempSync(join(tmpdir(), "limber-test-")); made.push(f); return f; };
afterAll(() => { for (const f of made) rmSync(f, { recursive: true, force: true, maxRetries: 5 }); });

describe("a newer version", () => {
  const page = "https://github.com/md8-habibullah/limber-animation-studio/releases/download/v9.1.0/Limber-Setup.exe";
  const installer = new TextEncoder().encode("the new installer".repeat(1000));
  const digest = `sha256:${createHash("sha256").update(installer).digest("hex")}`;
  const release = (more: object = {}, tag = "v9.1.0") => ({ tag_name: tag, body: "Better.", assets: [{ name: "limber.mcpb", size: 1, browser_download_url: "x" }, { name: "Limber-Setup.exe", size: installer.length, digest, browser_download_url: page, ...more }] });
  const says = (value: unknown, status = 200) => async () => new Response(JSON.stringify(value), { status });

  it("knows which of two versions is later", () => {
    expect([later("0.4.0", "0.3.9"), later("v1.0.0", "0.9.9"), later("0.10.0", "0.9.0"), later("0.4.0", "0.4.0"), later("0.3.9", "0.4.0"), later("0.4", "0.4.0")]).toEqual([true, true, true, false, false, false]);
  });
  it("finds it on the project's page, and nothing when this one is the newest", async () => {
    expect(await findNewer("0.4.0", "Limber-Setup.exe", says(release()))).toMatchObject({ version: "9.1.0", size: installer.length, from: page });
    expect(await findNewer("9.1.0", "Limber-Setup.exe", says(release()))).toBeNull();
    expect(await findNewer("0.4.0", "Limber-Setup.exe", says({}, 404))).toBeNull();
    expect(await findNewer("0.4.0", "Limber-Setup.exe", says({ ...release(), assets: [] }))).toBeNull();
  });
  it("offers each computer the file that fits it, and the pages that people download from name them all", async () => {
    const all = [["win32", "x64"], ["darwin", "arm64"], ["darwin", "x64"], ["linux", "x64"], ["linux", "arm64"], ["linux", "x64", true], ["linux", "arm64", true]] as const;
    const names = all.map(([system, arch, image]) => fileFor(system, arch, image));
    expect(names).toEqual(["Limber-Setup.exe", "Limber-mac-apple-silicon.dmg", "Limber-mac-intel.dmg", "Limber-linux-x64.deb", "Limber-linux-arm64.deb", "Limber-linux-x64.AppImage", "Limber-linux-arm64.AppImage"]);
    for (const page of ["README.md", "site/about/index.html", "docs/manual/start.md"]) for (const name of names) expect(readFileSync(page, "utf8"), page).toContain(`/releases/latest/download/${name}`);
    expect(await findNewer("0.4.0", "Limber-mac-intel.dmg", says(release()))).toBeNull();
  });
  it("trusts no file from elsewhere, and none without a checksum", async () => {
    await expect(findNewer("0.4.0", "Limber-Setup.exe", says(release({ browser_download_url: "https://example.com/Limber-Setup.exe" })))).rejects.toThrow(/cannot be checked/);
    await expect(findNewer("0.4.0", "Limber-Setup.exe", says(release({ digest: null })))).rejects.toThrow(/cannot be checked/);
    await expect(findNewer("0.4.0", "Limber-Setup.exe", async () => { throw new TypeError("fetch failed"); })).rejects.toThrow(/could not be reached/);
  });
  it("hands over the installer only when it arrived whole", async () => {
    const found = (await findNewer("0.4.0", "Limber-Setup.exe", says(release())))!;
    const into = join(folder(), "update");
    const seen: number[] = [];
    const at = await fetchInstaller(found, into, async () => new Response(installer), (d) => seen.push(d));
    expect(readFileSync(at)).toEqual(Buffer.from(installer));
    expect(seen.at(-1)).toBe(1);
    for (const wrong of [installer.slice(1), new Uint8Array([...installer.slice(1), 0]), new Uint8Array(installer.length * 2)]) {
      await expect(fetchInstaller(found, into, async () => new Response(wrong), () => {})).rejects.toThrow(/damaged/);
      expect(readdirSync(into).filter((n) => n.endsWith(".exe"))).toEqual([]);
    }
  });
});

describe("a Linux AppImage", () => {
  it("is started again by its file, and never by that of an AI app which is one too", () => {
    const env = { APPIMAGE: "/home/me/Limber.AppImage", APPDIR: "/tmp/.mount_LimberAb" };
    expect(appImage(env, "/tmp/.mount_LimberAb/limber")).toBe("/home/me/Limber.AppImage");
    expect(appImage({ APPIMAGE: "/home/me/Cursor.AppImage", APPDIR: "/tmp/.mount_CursorXy" }, "/opt/Limber/limber")).toBeNull();
    expect(appImage({}, "/opt/Limber/limber")).toBeNull();
  });
});

describe("the desktop app's files", () => {
  it("serves only what lies in the app's folder", async () => {
    const app = join(folder(), "app");
    mkdirSync(join(app, "assets"), { recursive: true });
    writeFileSync(join(app, "index.html"), "<p>");
    writeFileSync(join(app, "assets", "a.js"), "1");
    writeFileSync(join(app, "..", "secret.txt"), "no");
    expect(await pageFile(app, "/")).toMatchObject({ type: "text/html; charset=utf-8", lasting: false });
    expect(await pageFile(app, "/assets/a.js")).toMatchObject({ type: "text/javascript", lasting: true });
    for (const bad of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt", "/%00", "/%"]) expect(["damaged", null], bad).toContain(await pageFile(app, bad));
    expect(await pageFile(app, "/none.js")).toBeNull();
    expect(rules("")).not.toMatch(/https?:/);
  });
  it("writes a file whole or not at all, and leaves nothing beside it", () => {
    const f = folder();
    writeWhole(join(f, "a.limber"), "one", 0o666);
    writeWhole(join(f, "a.limber"), "two", 0o666);
    expect(readFileSync(join(f, "a.limber"), "utf8")).toBe("two");
    mkdirSync(join(f, "taken"));
    writeFileSync(join(f, "taken", "x"), "");
    expect(() => writeWhole(join(f, "taken"), "three")).toThrow();
    expect(readdirSync(f).sort()).toEqual(["a.limber", "taken"]);
  });
  it("changes a setting and keeps the others", () => {
    const f = folder();
    const home = new Home(f);
    const { secret } = home.settings;
    writeFileSync(join(f, "settings.json"), JSON.stringify({ secret, overwrite: true }));
    home.keep({ folders: ["~/Animations"] });
    expect(new Home(f).settings).toEqual({ secret, overwrite: true, folders: ["~/Animations"] });
  });
});

describe("Blender's own files", () => {
  it("looks for the newest Blender first, wherever Windows puts it", () => {
    const list = (at: string) => (at.endsWith("Blender Foundation") ? ["Blender 5.3", "Blender 5.10", "Blender 4.5"].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : []);
    const all = blenders({ ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" }, "win32", list);
    expect(all.slice(0, 2)).toEqual(["C:\\Program Files\\Blender Foundation\\Blender 5.10\\blender.exe", "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe"]);
    expect(all.at(-1)).toMatch(/WindowsApps\\blender\.exe$/);
    expect(blenders({ LIMBER_BLENDER: "/opt/b/blender" }, "linux")).toEqual(["/opt/b/blender"]);
    expect(glbName("a/Knight.v2.blend")).toBe("Knight.v2.glb");
  });
  it("takes them one by one, and from a folder only when nothing else is there", () => {
    const f = folder();
    mkdirSync(join(f, "work"));
    for (const n of ["a.blend", "work/b.blend", "work/b.glb"]) writeFileSync(join(f, n), "x");
    const folders = new Folders([f]);
    expect(folders.find("a.blend")).toHaveLength(1);
    expect(folders.find("work").map((x) => x.path)).toEqual(["b.glb"]);
    rmSync(join(f, "work", "b.glb"));
    expect(folders.find("work").map((x) => x.path)).toEqual(["b.blend"]);
    expect(existsSync(join(f, "a.blend"))).toBe(true);
  });
  it("are turned into GLB where that can be done, and explained where not", async () => {
    const piece = (path: string): Piece => ({ path, size: 1, open: async () => new Blob(["x"]) });
    const plain = await sortFiles([piece("knight.blend")]);
    expect(plain.left[0]!.why).toMatch(/glTF 2\.0/);
    const able = await sortFiles([piece("pack/knight.blend"), piece("bad.blend")], async (p) => { if (p.path === "bad.blend") throw new Error("It is damaged."); return { ...p, path: p.path.replace(".blend", ".glb") }; });
    expect(able.models.map((m) => m.path)).toEqual(["pack/knight.glb"]);
    expect(able.left).toEqual([{ path: "bad.blend", why: "It is damaged." }]);
  });
});
