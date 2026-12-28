import { pdfOf } from "../core/pdf";
import {
  type Balloon, type BalloonKind, BALLOONS, balloonSize, drawPage, EMPTY, inside, LAYOUTS, type LayoutId, newPage, type Page, pageHeight, type Panel, panelShapes, PAPERS, type PaperId, type Picture, type Point, relayout,
} from "../labs/comic";
import { askToDelete, h, percent, pick, slider } from "./dom";
import { saveFile } from "./computer";
import { jpegOf, pngOf, zipOf } from "./photo";
import type { Board } from "./scene";
import type { Studio } from "./studio";

/** Reads the letters and the pictures that pages are drawn with. */
export async function readPictures(board: Board, into: Map<string, Picture>): Promise<void> {
  await Promise.all([`700 20px "Comic Neue"`, `italic 700 20px "Comic Neue"`, "400 20px Bangers"].map((f) => document.fonts.load(f)));
  await Promise.all(board.shots.map(async (s) => { if (!into.has(s.id)) into.set(s.id, { source: await createImageBitmap(s.picture), width: s.width, height: s.height }); }));
}
export function renderPage(p: Page, wide: number, pictures: ReadonlyMap<string, Picture>): HTMLCanvasElement {
  const sheet = h("canvas", { width: Math.round(wide), height: Math.round(wide * pageHeight(p)) });
  const ink = sheet.getContext("2d")!;
  ink.imageSmoothingQuality = "high";
  ink.scale(sheet.width, sheet.width);
  drawPage(ink, p, pictures);
  return sheet;
}
export async function pagesPdf(pages: readonly Page[], pictures: ReadonlyMap<string, Picture>): Promise<Blob> {
  const made = [];
  for (const each of pages) {
    const { inches } = PAPERS[each.paper];
    const sheet = renderPage(each, inches * 220, pictures);
    made.push({ jpeg: await jpegOf(sheet), width: sheet.width, height: sheet.height, inches });
  }
  return new Blob([pdfOf(made) as BlobPart], { type: "application/pdf" });
}

/** The comic page over the stage, and the tools beside it. */
export function comicPanel(studio: Studio, stage: HTMLElement, board: Board): HTMLElement {
  let pages: Page[] = [];
  let at = 0;
  let panel = 0;
  let balloon: string | null = null;
  const pictures = new Map<string, Picture>();
  const canvas = h("canvas", { class: "page", tabIndex: 0, "aria-label": "The comic page. Click a panel or a balloon to change it." });
  const desk = h("div", { class: "page-desk", hidden: true }, canvas);
  stage.append(desk);

  const page = () => pages[at]!;
  const picked = () => page().balloons.find((b) => b.id === balloon) ?? null;
  const saving = new Map<string, number>();
  const change = (to: Partial<Page>) => {
    pages[at] = { ...page(), ...to };
    const now = pages[at];
    clearTimeout(saving.get(now.id));
    saving.set(now.id, window.setTimeout(() => void studio.attempt(() => studio.store.put("pages", pages.find((p) => p.id === now.id) ?? now)), 400));
    draw();
  };
  const changePanel = (to: Partial<Panel>) => change({ panels: page().panels.map((p, i) => (i === panel ? { ...p, ...to } : p)) });
  const changeBalloon = (to: Partial<Balloon>) => change({ balloons: page().balloons.map((b) => (b.id === balloon ? { ...b, ...to } : b)) });

  // Drawing -------------------------------------------------------------------------------------
  const load = async () => {
    await readPictures(board, pictures);
    draw();
  };
  let queued = false;
  const draw = () => {
    if (queued || desk.hidden) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!pages.length) return;
      const tall = pageHeight(page());
      const wide = Math.max(120, Math.min(stage.clientWidth - 48, (stage.clientHeight - 48) / tall));
      const ratio = Math.min(devicePixelRatio, 2);
      canvas.style.width = `${wide}px`;
      canvas.width = Math.round(wide * ratio);
      canvas.height = Math.round(wide * tall * ratio);
      const ink = canvas.getContext("2d")!;
      ink.imageSmoothingQuality = "high";
      ink.scale(canvas.width, canvas.width);
      drawPage(ink, page(), pictures);
      ink.strokeStyle = "#2f86b8";
      ink.fillStyle = "#2f86b8";
      ink.lineWidth = 2 / wide;
      const b = picked();
      if (!b) {
        const shape = panelShapes(page())[panel];
        if (!shape) return;
        ink.beginPath();
        shape.forEach(([x, y]) => ink.lineTo(x, y));
        ink.closePath();
        ink.lineWidth = 3 / wide;
        ink.stroke();
        return;
      }
      const [rx, ry] = balloonSize(ink, b);
      ink.setLineDash([5 / wide, 4 / wide]);
      ink.strokeRect(b.x - rx - 0.006, b.y - ry - 0.006, rx * 2 + 0.012, ry * 2 + 0.012);
      ink.setLineDash([]);
      if (b.tail) { ink.beginPath(); ink.arc(b.tail.x, b.tail.y, 6 / wide, 0, Math.PI * 2); ink.fill(); }
    });
  };

  // The mouse -----------------------------------------------------------------------------------
  const spot = (e: PointerEvent | WheelEvent): Point => { const box = canvas.getBoundingClientRect(); return [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.width]; };
  let drag: ((p: Point) => void) | null = null;
  const over = ([x, y]: Point) => [...page().balloons].reverse().find((b) => { const [rx, ry] = balloonSize(canvas.getContext("2d")!, b); return Math.abs(x - b.x) < rx && Math.abs(y - b.y) < ry; });
  canvas.addEventListener("pointerdown", (e) => {
    const from = spot(e);
    const now = picked();
    canvas.setPointerCapture(e.pointerId);
    if (now?.tail && Math.hypot(now.tail.x - from[0], now.tail.y - from[1]) * canvas.clientWidth < 12) {
      drag = ([x, y]) => changeBalloon({ tail: { x, y } });
      return;
    }
    const b = over(from);
    balloon = b?.id ?? null;
    if (b) drag = ([x, y]) => changeBalloon({ x: b.x + x - from[0], y: b.y + y - from[1], tail: b.tail && { x: b.tail.x + x - from[0], y: b.tail.y + y - from[1] } });
    else {
      const hit = panelShapes(page()).findIndex((s) => inside(from, s));
      if (hit >= 0) {
        panel = hit;
        const p = page().panels[hit]!;
        const clamp = (v: number) => Math.min(1, Math.max(-1, v));
        if (p.shot) drag = ([x, y]) => changePanel({ x: clamp(p.x - (x - from[0]) * 5), y: clamp(p.y - (y - from[1]) * 5) });
      }
    }
    show();
    draw();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (drag && canvas.hasPointerCapture(e.pointerId)) drag(spot(e));
    else canvas.style.cursor = over(spot(e)) ? "move" : "pointer";
  });
  const letGo = () => { drag = null; };
  canvas.addEventListener("pointerup", letGo);
  canvas.addEventListener("pointercancel", letGo);
  canvas.addEventListener("wheel", (e) => {
    const hit = panelShapes(page()).findIndex((s) => inside(spot(e), s));
    if (hit < 0 || !page().panels[hit]!.shot) return;
    e.preventDefault();
    panel = hit;
    changePanel({ zoom: Math.min(4, Math.max(1, page().panels[hit]!.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))) });
  }, { passive: false });
  const removeBalloon = () => { change({ balloons: page().balloons.filter((b) => b.id !== balloon) }); balloon = null; show(); };
  addEventListener("keydown", (e) => {
    if (desk.hidden || (e.target as HTMLElement).closest("input, select, textarea, button")) return;
    // The timeline's keys do nothing while the page is in front of it.
    if (e.ctrlKey || e.metaKey || ["Tab", "?", "F1"].includes(e.key)) return;
    e.stopImmediatePropagation();
    if ((e.key === "Delete" || e.key === "Backspace") && balloon) { e.preventDefault(); removeBalloon(); }
    if (e.key === "Escape") { balloon = null; show(); draw(); }
  }, true);

  // The tools -----------------------------------------------------------------------------------
  const tools = h("div", { class: "tool" });
  const say = (kind: BalloonKind) => {
    const shape = panelShapes(page())[panel]!;
    const [x, y] = [0, 1].map((k) => shape.reduce((n, p) => n + p[k]!, 0) / 4) as [number, number];
    const top = Math.min(...shape.map((p) => p[1]));
    const left = Math.min(...shape.map((p) => p[0])), wide = Math.max(...shape.map((p) => p[0])) - left, tall = Math.max(...shape.map((p) => p[1])) - top;
    const words = { speech: "Say something", thought: "Think it over", shout: "Look out!", caption: "Meanwhile…", sound: "Crash" }[kind];
    const made: Balloon = { id: crypto.randomUUID(), kind, text: words, ...(kind === "sound" ? { x, y } : { x: left + wide * 0.3, y: top + tall * 0.16 }), size: 1, tail: kind === "caption" || kind === "sound" ? null : { x: left + wide * 0.44, y: top + tall * 0.32 } };
    change({ balloons: [...page().balloons, made] });
    balloon = made.id;
    show();
    tools.querySelector("textarea")?.select();
  };
  const show = () => {
    if (!pages.length) return;
    const now = page();
    const p = now.panels[panel] ?? EMPTY;
    const b = picked();
    const text = b && h("textarea", { rows: 3, value: b.text, "aria-label": "Words in the balloon", oninput: () => changeBalloon({ text: text!.value }) });
    const parts: (Node | string | false | null)[] = [
      h("h2", {}, "Comic pages"),
      h("div", { class: "buttons" }, h("div", { class: "tabs wrap" }, pages.map((_, i) => h("button", { "aria-current": i === at ? "page" : undefined, "aria-label": `Page ${i + 1}`, onclick: () => { at = i; panel = 0; balloon = null; show(); draw(); } }, String(i + 1)))),
        h("button", { onclick: () => { pages.splice(at + 1, 0, newPage(now.paper, now.layout)); at++; panel = 0; balloon = null; renumber(); show(); draw(); } }, "Add page")),
      pick("Paper", Object.entries(PAPERS).map(([id, v]) => [id as PaperId, v.name] as const), now.paper, (paper) => { change({ paper }); }),
      pick("Panels", Object.entries(LAYOUTS).map(([id, v]) => [id as LayoutId, v.name] as const), now.layout, (layout) => { pages[at] = relayout(page(), layout); panel = 0; change({}); show(); }),
      slider({ label: "Slanted panels", min: 0, max: 1, step: 0.05, value: now.slant, show: percent, onmove: (slant) => change({ slant }) }),
      slider({ label: "Space between", min: 0.006, max: 0.05, step: 0.002, value: now.gutter, show: (v) => `${Math.round(v * 1000) / 10}%`, onmove: (gutter) => change({ gutter }) }),
      h("h2", {}, `Picture in panel ${panel + 1}`),
      board.shots.length
        ? h("div", { class: "thumbs" }, board.shots.map((s, i) => h("button", { class: "thumb", "aria-pressed": String(p.shot === s.id), title: `Shot ${i + 1}`, onclick: () => { changePanel({ shot: p.shot === s.id ? null : s.id, zoom: 1, x: 0, y: 0 }); show(); } }, h("img", { src: board.url(s), alt: `Shot ${i + 1}` }))))
        : h("p", { class: "hint" }, "Take some shots on the Story tab first. They appear here."),
      p.shot !== null && slider({ label: "Zoom", min: 1, max: 4, step: 0.02, value: p.zoom, show: percent, onmove: (zoom) => changePanel({ zoom }) }),
      p.shot !== null && h("p", { class: "hint" }, "Drag the picture to choose the part that shows."),
      h("h2", {}, "Balloons"),
      h("div", { class: "buttons" }, (Object.keys(BALLOONS) as BalloonKind[]).map((k) => h("button", { onclick: () => say(k) }, BALLOONS[k]))),
      b && h("div", { class: "tool-part" }, text,
        pick("Kind", Object.entries(BALLOONS) as [BalloonKind, string][], b.kind, (kind) => { changeBalloon({ kind, tail: kind === "caption" || kind === "sound" ? null : (picked()!.tail ?? { x: b.x + 0.03, y: b.y + 0.12 }) }); show(); }),
        slider({ label: "Size", min: 0.5, max: 3, step: 0.05, value: b.size, show: percent, onmove: (size) => changeBalloon({ size }) }),
        h("div", { class: "buttons" }, h("button", { onclick: removeBalloon }, "Remove balloon"))),
      h("h2", {}, "Save"),
      h("div", { class: "buttons" },
        h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
          await saveFile(await pagesPdf(pages, pictures), "comic.pdf");
        }) }, "All pages as PDF"),
        h("button", { onclick: () => void studio.attempt(async () => {
          const files: Record<string, Blob> = {};
          for (const [i, each] of pages.entries()) files[`page_${String(i + 1).padStart(2, "0")}.png`] = await pngOf(renderPage(each, PAPERS[each.paper].inches * 300, pictures));
          await saveFile(await zipOf(files), "comic_pages.zip");
        }) }, "All pages as PNG")),
      pages.length > 1 && h("div", { class: "buttons" }, h("button", { onclick: async () => {
        if (!await askToDelete(`Delete page ${at + 1}?`, "This cannot be undone.")) return;
        const [gone] = pages.splice(at, 1);
        clearTimeout(saving.get(gone!.id));
        void studio.attempt(() => studio.store.remove("pages", gone!.id));
        at = Math.max(0, at - 1);
        balloon = null;
        show();
        draw();
      } }, "Delete this page")),
    ];
    tools.replaceChildren(...parts.filter((x): x is Node => Boolean(x)));
  };
  /** Pages keep their order by the time they carry. */
  const renumber = () => { pages = pages.map((p, i) => ({ ...p, savedAt: i })); for (const p of pages) void studio.attempt(() => studio.store.put("pages", p)); };

  tools.addEventListener("shown", () => {
    desk.hidden = false;
    void studio.attempt(async () => {
      if (!pages.length) pages = (await studio.store.all("pages")).reverse();
      if (!pages.length) pages = [newPage()];
      show();
      await load();
    });
  });
  tools.addEventListener("left", () => { desk.hidden = true; });
  studio.on("shots", () => {
    for (const id of [...pictures.keys()]) if (!board.shots.some((s) => s.id === id)) pictures.delete(id);
    if (!desk.hidden) { show(); void studio.attempt(load); }
  });
  studio.on("pages", () => { pages = []; at = panel = 0; balloon = null; if (!desk.hidden) tools.dispatchEvent(new Event("shown")); });
  new ResizeObserver(draw).observe(stage);
  return tools;
}
