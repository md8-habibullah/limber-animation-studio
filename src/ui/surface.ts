import { type Coat, coatOf, type Paint, picturesReady, PLAIN, surfacesOf } from "../labs/surface";
import { filesButton, h, percent, pick, slider } from "./dom";
import type { Studio } from "./studio";

/** Keeps what was changed about a character's surface with the character. */
export function keepPaint(studio: Studio): void {
  let timer = 0;
  let last: Paint = studio.now.paint;
  studio.on("character", () => { last = studio.now.paint; });
  studio.on("paint", () => {
    const { paint, character: { id } } = studio.now;
    if (paint === last) return;
    last = paint;
    clearTimeout(timer);
    timer = window.setTimeout(() => void studio.attempt(async () => {
      if (Object.keys(paint).length) await studio.store.put("paints", { id, savedAt: Date.now(), paint });
      else if (await studio.store.one("paints", id)) await studio.store.remove("paints", id);
    }), 500);
  });
}

export function surfacePanel(studio: Studio): HTMLElement {
  let name = "";
  const box = h("div", { class: "tool-part" });
  const change = (coat: Coat, run: string | null = null) => {
    const { paint } = studio.now;
    studio.setPaint(`Change ${name}`, { ...paint, [name]: { ...paint[name], ...coat } }, run && `${name} ${run}`);
  };
  const color = (label: string, value: string, key: "color" | "glow", more: Coat = {}) => {
    const input = h("input", { type: "color", value, "aria-label": label, oninput: () => change({ [key]: input.value, ...more }, key) });
    return h("label", { class: "pick line" }, h("span", {}, label), input);
  };
  const show = () => {
    const { model } = studio.character;
    const all = surfacesOf(model);
    if (!all.length) { box.replaceChildren(h("p", { class: "hint" }, "This character has no surface to change.")); return; }
    if (!all.some((s) => s.name === name)) name = all[0]!.name;
    const coat = coatOf(model, studio.now.paint, name);
    const { before } = all.find((s) => s.name === name)!;
    const range = (label: string, key: "rough" | "metal" | "solid" | "glowing" | "tiles", value: number, max = 1, step = 0.01, view = percent, min = 0) => slider({ label, min, max, step, value, show: view, onmove: (v) => change({ [key]: v }, key) });
    const parts: readonly (HTMLElement | false | null | undefined)[] = [
      pick("Surface", all.map((s) => [s.name, s.name] as const), name, (v) => { name = v; show(); }),
      before.color && color("Color", coat.color, "color"),
      before.map !== undefined && h("div", { class: "buttons" },
        filesButton(coat.picture ? "Another picture" : "Lay a picture over it", ([file]) => void studio.attempt(async () => {
          if (!file!.type.startsWith("image/")) throw new Error("Choose a picture: PNG, JPG or WebP.");
          change({ picture: file!, ...(coat.picture ? {} : { color: "#ffffff" }) });
          await picturesReady(studio.now.paint);
          studio.emit("frame");
        }), { accept: "image/*" }),
        coat.picture && h("button", { class: "quiet-button", onclick: () => change({ picture: null }) }, "Take the picture away")),
      studio.now.paint[name]?.picture && range("Repeats", "tiles", coat.tiles, 12, 1, (v) => `${v} times`, 1),
      before.roughness !== undefined && range("Rough", "rough", coat.rough),
      before.metalness !== undefined && range("Metal", "metal", coat.metal),
      range("Solid", "solid", coat.solid, 1, 0.01, percent, 0.05),
      before.emissive && h("div", { class: "tool-part expert" }, color("Shines by itself in", coat.glow, "glow"), range("How strongly", "glowing", coat.glowing, 5, 0.05, (v) => v.toFixed(2))),
      h("div", { class: "buttons" },
        h("button", { disabled: !coat.own, onclick: () => { const { [name]: _, ...paint } = studio.now.paint; studio.setPaint(`${name} as it came`, paint); } }, "As it came"),
        h("button", { class: "quiet-button", disabled: studio.now.paint === PLAIN || !Object.keys(studio.now.paint).length, onclick: () => studio.setPaint("All surfaces as they came", PLAIN) }, "All as they came")),
    ];
    box.replaceChildren(...parts.filter((e): e is HTMLElement => Boolean(e)));
  };
  const panel = h("div", { class: "tool", "data-help": "surface" }, h("h2", {}, "Surface"), h("p", { class: "hint" }, "Changes are kept with the character and go into exported files."), box);
  // A slider that is being dragged must not be replaced under the pointer.
  studio.on(["paint", "character"], () => { if (panel.isConnected && !box.querySelector("input:active")) show(); });
  panel.addEventListener("change", () => setTimeout(show));
  panel.addEventListener("shown", show);
  return panel;
}
