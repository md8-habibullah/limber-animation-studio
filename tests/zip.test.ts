import { strToU8, type Zippable, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { findBeside, type Piece, pieceOf, sortFiles } from "../src/core/bundle";
import { readZip, safePath } from "../src/core/zip";

const blob = (b: Uint8Array) => new Blob([b as BlobPart]);
const zip = (files: Zippable, level: 0 | 6 = 6) => zipSync(files, { level });
const textOf = async (p: Piece) => (await p.open()).text();
const paths = (all: readonly Piece[]) => all.map((p) => p.path).sort();

describe("ZIP files", () => {
  it.each([0, 6] as const)("gives back every file as it was packed (level %i)", async (level) => {
    const long = "walk ".repeat(50_000);
    const all = await readZip(blob(zip({ "a.txt": strToU8("one"), "deep/er/b.txt": strToU8(long), "ünïcode.txt": strToU8("two"), "empty/": new Uint8Array() }, level)));
    expect(paths(all)).toEqual(["a.txt", "deep/er/b.txt", "ünïcode.txt"]);
    expect(await textOf(all.find((p) => p.path.endsWith("b.txt"))!)).toBe(long);
    expect(all.find((p) => p.path === "a.txt")!.size).toBe(3);
  });

  it("keeps every path inside its own folder", async () => {
    expect(["../../x", "/etc/x", "C:\\games\\x", "a/./b/../x"].map(safePath)).toEqual(["x", "etc/x", "games/x", "a/b/x"]);
    expect(paths(await readZip(blob(zip({ "../../evil.glb": strToU8("x") }))))).toEqual(["evil.glb"]);
  });

  it("says what is wrong with a file that is cut short, changed, locked or no ZIP at all", async () => {
    const good = zip({ "a.txt": strToU8("hello there, hello there") }, 0);
    await expect(readZip(blob(good.subarray(0, 40)))).rejects.toThrow("download was not finished");
    await expect(readZip(new Blob(["this is no ZIP file at all"]))).rejects.toThrow("could not be opened");
    const changed = good.slice();
    changed[37]! ^= 1;
    await expect((await readZip(blob(changed)))[0]!.open()).rejects.toThrow("damaged inside");
    const at = Buffer.from(good).indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    const locked = good.slice();
    locked[at + 8]! |= 1;
    await expect((await readZip(blob(locked)))[0]!.open()).rejects.toThrow("password");
  });

  it("stops unpacking when more comes out than the table says", async () => {
    const bomb = zip({ "a.txt": new Uint8Array(3_000_000) });
    const at = Buffer.from(bomb).indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    new DataView(bomb.buffer, bomb.byteOffset).setUint32(at + 24, 1000, true);
    await expect((await readZip(blob(bomb)))[0]!.open()).rejects.toThrow("damaged inside");
  });
});

describe("sorting what someone brings in", () => {
  it("opens ZIPs, also inside each other, and tells characters, animations and pictures apart", async () => {
    const inner = zip({ "walk.bvh": strToU8("x"), "Skin.png": strToU8("x") });
    const shelf = await sortFiles([
      pieceOf("pack.zip", blob(zip({ "Hero.fbx": strToU8("x"), "more/anims.zip": inner, "__MACOSX/._Hero.fbx": strToU8("x"), ".DS_Store": strToU8("x"), "readme.txt": strToU8("x"), "Hero.blend": strToU8("x"), "odd.xyz": strToU8("x") }))),
      pieceOf("mine.limber", new Blob(["x"])),
    ]);
    expect(paths(shelf.models)).toEqual(["pack/Hero.fbx"]);
    expect(paths(shelf.motions)).toEqual(["pack/more/anims/walk.bvh"]);
    expect(paths(shelf.beside)).toEqual(["pack/more/anims/Skin.png"]);
    expect(paths(shelf.projects)).toEqual(["mine.limber"]);
    expect(shelf.left.map((l) => l.path).sort()).toEqual(["pack/Hero.blend", "pack/odd.xyz"]);
    expect(shelf.left.find((l) => l.path.endsWith("blend"))!.why).toContain("Blender");
  });

  it("goes on with the rest when one ZIP is damaged", async () => {
    const shelf = await sortFiles([pieceOf("bad.zip", new Blob(["nothing"])), pieceOf("a.glb", new Blob(["x"]))]);
    expect(shelf.models).toHaveLength(1);
    expect(shelf.left[0]!.why).toContain("could not be opened");
  });

  it("finds a model's pictures by their path, their name, or their name as another kind", () => {
    const beside = ["pack/tex/skin.png", "pack/other/skin.png", "pack/tex/cloth.webp"].map((p) => pieceOf(p, new Blob()));
    expect(findBeside("pack/hero.gltf", "other/skin.png", beside)?.path).toBe("pack/other/skin.png");
    expect(findBeside("pack/tex/hero.fbx", "C:\\Users\\Maker\\Skin.PNG", beside)?.path).toBe("pack/tex/skin.png");
    expect(findBeside("pack/hero.fbx", "../source/cloth.tga", beside)?.path).toBe("pack/tex/cloth.webp");
    expect(findBeside("pack/hero.gltf", "tex%2Fskin.png?v=2", beside)?.path).toBe("pack/tex/skin.png");
    expect(findBeside("pack/hero.fbx", "hat.png", beside)).toBeNull();
  });
});
