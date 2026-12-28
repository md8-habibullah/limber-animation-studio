import "./fakedom";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorOf } from "../src/core/markdown";
import { Humanoid } from "../src/core/humanoid";
import { CARDS } from "../src/ui/guide";
import { split } from "../src/ui/hints";
import { readWay } from "../src/ui/welcome";
import { HINTS, wordsFor } from "../src/ui/hintwords";
import { ANIMALS, buildAnimal } from "../src/labs/animals";
import { readRig } from "../src/core/rig";
import { loadCharacter } from "./load";

const manual = join(import.meta.dirname, "../docs/manual");

describe("help inside the app", () => {
  it("has steps for every tool, tab and view of the timeline", () => {
    const main = readFileSync(join(import.meta.dirname, "../src/main.ts"), "utf8");
    const tools = [...main.slice(main.indexOf("const tools = {"), main.indexOf("type ToolName")).matchAll(/^ {4}(\w+): \{/gm)].map((m) => m[1]!);
    expect(tools.length).toBeGreaterThan(12);
    for (const name of [...tools, "Library", "My animations", "Poses", "Characters", "joints", "keys", "curves", "strips"]) expect(CARDS[name], name).toBeDefined();
  });
  it("sends readers to pages of the manual that are there", () => {
    for (const [name, card] of Object.entries(CARDS)) {
      const [page, part] = card.page.split("#") as [string, string?];
      const file = join(manual, `${page}.md`);
      expect(existsSync(file), `${name}: ${card.page}`).toBe(true);
      if (part) expect([...readFileSync(file, "utf8").matchAll(/^#{1,4}\s+(.*)$/gm)].map((m) => anchorOf(m[1]!)), `${name}: ${card.page}`).toContain(part);
    }
  });
  it("goes on with the welcome where somebody was, whatever is in the browser's storage", () => {
    const start = { part: "welcome", step: 0 };
    expect(readWay(null)).toBeNull();
    expect(readWay('{"part":"first","step":4}')).toEqual({ part: "first", step: 4 });
    expect(readWay('{"part":"tour","step":0}')).toEqual({ part: "tour", step: 0 });
    // What versions before 1.1 wrote: finished, asked three times, asked once.
    expect([readWay("yes")!.part, readWay("3")!.part, readWay("1")!.part]).toEqual(["done", "done", "welcome"]);
    for (const damaged of ["", "{", "null", "[]", "12", '"tour"', '{"part":"other","step":2}', '{"step":2}']) expect(readWay(damaged), damaged).toEqual(start);
    for (const step of ["-1", "2.5", '"3"', "1e9", "null"]) expect(readWay(`{"part":"tour","step":${step}}`), step).toEqual({ part: "tour", step: 0 });
  });
  it("tells the key from the words", () => {
    expect(split("Play or pause (Space)")).toEqual({ text: "Play or pause", key: "Space" });
    expect(split("Save (Ctrl+Shift+S)")).toEqual({ text: "Save", key: "Ctrl+Shift+S" });
    expect(split("All keys (?)")).toEqual({ text: "All keys", key: "?" });
    expect(split("Brings in files (FBX or GLB)")).toEqual({ text: "Brings in files (FBX or GLB)", key: null });
  });
  it("finds the words for a control, first those for its own panel", () => {
    expect(wordsFor("Discard")).toBe(HINTS.Discard);
    expect(wordsFor("Keep the fall")).toBe(HINTS["Keep the*"]);
    expect(wordsFor("Nothing like this")).toBeNull();
    expect(wordsFor("")).toBeNull();
    for (const [on, words] of Object.entries(HINTS)) expect(words.endsWith(".") && !words.slice(0, -1).includes(". "), `${on}: one sentence needs no full stop`).toBe(false);
  });
  it("calls joints by names that people use, and leaves strange ones alone", async () => {
    const { rig } = readRig(await loadCharacter());
    const body = new Humanoid(rig);
    expect(body.nameOf(body.need("hand_l"))).toBe("Left hand");
    expect(body.nameOf(body.need("pelvis"))).toBe("Hips");
    const dog = readRig(buildAnimal(ANIMALS.dog!)).rig;
    expect(new Humanoid(dog).nameOf(0)).toBe(dog.bones[0]!.name);
  });
});
