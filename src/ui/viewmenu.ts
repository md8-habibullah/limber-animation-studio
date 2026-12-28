import { settings, onSettings, set, type PanelId } from "./settings";
import { isShown, PANEL_NAMES, resetSpace, togglePanel } from "./dock";
import { check, h, pick } from "./dom";
import { tip } from "./keys";
import type { DrawStyle, Pivot, Viewport } from "./viewport";
import type { Studio } from "./studio";

const STYLES: readonly (readonly [DrawStyle, string])[] = [["full", "As it is"], ["clay", "Clay"], ["glass", "See-through"], ["wire", "Wires"], ["dark", "Silhouette"]];
const PIVOTS: readonly (readonly [Pivot, string])[] = [["joint", "Its own middle"], ["floor", "The floor below it"], ["foot_l", "The left foot"], ["foot_r", "The right foot"], ["head", "The head"]];

/** The button on the stage with everything about how the character is shown. */
export function viewButton(view: Viewport, studio: Studio): HTMLElement {
  const box = h("div", { class: "popover view-box", id: "view-box", popover: "auto" });
  const number = (label: string, value: number, min: number, max: number, step: number, unit: string, onset: (v: number) => void) => {
    const input = h("input", { type: "number", min: String(min), max: String(max), step: String(step), value: String(value), onchange: () => onset(Math.min(max, Math.max(min, input.valueAsNumber || value))) });
    return h("label", { class: "pick line" }, h("span", {}, label), input, h("small", {}, unit));
  };
  const seg = <T extends string>(options: readonly (readonly [T, string, string?])[], now: T, onset: (v: T) => void) =>
    h("div", { class: "tabs seg", role: "radiogroup" }, ...options.map(([v, name, title]) => h("button", { role: "radio", "aria-checked": String(v === now), "aria-selected": String(v === now), title, onclick: () => { onset(v); show(); } }, name)));
  const show = () => {
    const s = settings();
    const redraw = <K extends "showPath" | "ghostKeys" | "bones" | "fingers">(key: K) => (on: boolean) => { view[key] = on; view.redraw(); };
    box.replaceChildren(
      h("section", {}, h("h3", {}, "Look from"), h("div", { class: "buttons" },
        ...([["start", "The start", "look_at_all"], ["front", "The front", "view_front"], ["side", "The side", "view_side"], ["top", "Above", "view_top"]] as const).map(([side, name, key]) => h("button", { title: tip(key), onclick: () => view.lookFromSide(side) }, name)))),
      h("section", {}, h("h3", {}, "Movement"),
        check("Motion trails", view.showPath, redraw("showPath"), tip("trails")),
        check("Ghosts of nearby frames", view.ghostGap > 0, (on) => { view.setGhosts(on ? 5 : 0); show(); }, tip("ghosts")),
        view.ghostGap > 0 && h("div", { class: "indent" },
          number("Frames apart", view.ghostGap, 1, 60, 1, "", (v) => view.setGhosts(v)),
          number("On each side", view.ghostCount, 1, 4, 1, "", (v) => { view.ghostCount = v; view.setGhosts(view.ghostGap); }),
          check("On the keys instead", view.ghostKeys, redraw("ghostKeys")))),
      h("section", {}, h("h3", {}, "Look"),
        pick("Drawn", STYLES, view.drawStyle, (v) => { view.drawStyle = v; view.redraw(); }),
        check("Bones through the body", view.bones, redraw("bones")),
        check("Finger joints", view.fingers, redraw("fingers")),
        check("Floor grid", view.grid.visible, (on) => { view.grid.visible = on; view.redraw(); }),
        check("Four views at once", view.four, (on) => view.setFour(on), tip("four_views"))),
      h("section", {}, h("h3", {}, "Camera follows"), seg([["body", "The body"], ["joint", "The joint"], ["nothing", "Nothing"]] as const, s.follow, (follow) => set({ follow }))),
      h("section", { class: "expert" }, h("h3", {}, "Handles"),
        seg([["own", "Along the joint"], ["world", "Along the world"]] as const, s.space, (space) => { set({ space }); view.redraw(); studio.emit("settings"); }),
        pick("The whole body turns about", PIVOTS, view.pivot, (v) => { view.pivot = v; studio.emit("settings"); }),
        check("Turn and move in steps", s.snap, (snap) => { set({ snap }); studio.emit("settings"); }, tip("snap")),
        number("Turns by", s.turnStep, 1, 90, 1, "degrees", (turnStep) => { set({ turnStep }); studio.emit("settings"); }),
        number("Moves by", s.moveStep, 0.5, 100, 0.5, "cm", (moveStep) => { set({ moveStep }); studio.emit("settings"); })),
      h("section", {}, h("h3", {}, "Panels"),
        ...(Object.keys(PANEL_NAMES) as PanelId[]).map((id) => check(PANEL_NAMES[id], isShown(id), () => togglePanel(id))),
        h("div", { class: "buttons" }, h("button", { class: "quiet-button", onclick: resetSpace }, "Put the panels back"))));
  };
  box.addEventListener("beforetoggle", (e) => { if ((e as ToggleEvent).newState === "open") show(); });
  onSettings(() => { if (box.matches(":popover-open")) show(); });
  return h("div", { class: "view-tools" }, h("button", { popoverTargetElement: box, title: "How the character is shown" }, "View"), box);
}
