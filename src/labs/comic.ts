export type BalloonKind = "speech" | "thought" | "shout" | "caption" | "sound";
export const BALLOONS: Record<BalloonKind, string> = { speech: "Speech", thought: "Thought", shout: "Shout", caption: "Caption", sound: "Sound" };

export interface Balloon {
  readonly id: string;
  readonly kind: BalloonKind;
  readonly text: string;
  /** The middle of it. Everything on a page is measured in page widths. */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** The tip of the tail, or null for none. */
  readonly tail: { readonly x: number; readonly y: number } | null;
}
export interface Panel {
  readonly shot: string | null;
  /** 1 just fills the panel. */
  readonly zoom: number;
  /** -1 to 1: which part of the picture shows. */
  readonly x: number;
  readonly y: number;
}
export interface Page {
  readonly id: string;
  readonly savedAt: number;
  readonly paper: PaperId;
  readonly layout: LayoutId;
  readonly gutter: number;
  /** How far the upright gutters lean. */
  readonly slant: number;
  readonly panels: readonly Panel[];
  readonly balloons: readonly Balloon[];
}

export const PAPERS = {
  comic: { name: "Comic book", ratio: 6.625 / 10.25, inches: 6.625 },
  a4: { name: "A4", ratio: 210 / 297, inches: 8.27 },
  square: { name: "Square", ratio: 1, inches: 8 },
  screen: { name: "Wide screen", ratio: 16 / 9, inches: 13.33 },
  scroll: { name: "Phone scroll", ratio: 9 / 20, inches: 5 },
} as const;
export type PaperId = keyof typeof PAPERS;

/** Rows from the top: the height of each, and the widths of the panels in it. */
export const LAYOUTS = {
  one: { name: "1, full page", rows: [[1, [1]]] },
  two: { name: "2 rows", rows: [[1, [1]], [1, [1]]] },
  three: { name: "3 rows", rows: [[1, [1]], [1, [1]], [1, [1]]] },
  four: { name: "2 by 2", rows: [[1, [1, 1]], [1, [1, 1]]] },
  open: { name: "Wide top, then 2", rows: [[1.25, [1]], [1, [1, 1]]] },
  close: { name: "2, then wide", rows: [[1, [1, 1]], [1.25, [1]]] },
  five: { name: "5, uneven", rows: [[1, [1.5, 1]], [0.8, [1]], [1, [1, 1.5]]] },
  six: { name: "2 by 3", rows: [[1, [1, 1]], [1, [1, 1]], [1, [1, 1]]] },
  seven: { name: "7, action", rows: [[1, [1, 1, 1]], [1.5, [1]], [1, [1, 1.4, 1]]] },
  nine: { name: "3 by 3", rows: [[1, [1, 1, 1]], [1, [1, 1, 1]], [1, [1, 1, 1]]] },
  strip: { name: "Strip of 3", rows: [[1, [1, 1, 1]]] },
} as const satisfies Record<string, { name: string; rows: readonly (readonly [number, readonly number[]])[] }>;
export type LayoutId = keyof typeof LAYOUTS;

export type Point = readonly [number, number];
export const pageHeight = (page: Pick<Page, "paper">) => 1 / PAPERS[page.paper].ratio;
export const panelCount = (layout: LayoutId) => LAYOUTS[layout].rows.reduce((n, [, widths]) => n + widths.length, 0);
export const EMPTY: Panel = { shot: null, zoom: 1, x: 0, y: 0 };

export function newPage(paper: PaperId = "comic", layout: LayoutId = "open"): Page {
  return { id: crypto.randomUUID(), savedAt: Date.now(), paper, layout, gutter: 0.022, slant: 0, panels: Array.from({ length: panelCount(layout) }, () => EMPTY), balloons: [] };
}
/** Another layout on the same page. The pictures move to the new panels in order. */
export function relayout(page: Page, layout: LayoutId): Page {
  const kept = page.panels.filter((p) => p.shot);
  return { ...page, layout, panels: Array.from({ length: panelCount(layout) }, (_, i) => kept[i] ?? EMPTY) };
}

/** The corners of each panel, clockwise from its top left. */
export function panelShapes(page: Page): Point[][] {
  const { rows } = LAYOUTS[page.layout] as { rows: readonly (readonly [number, readonly number[]])[] };
  const margin = 0.045;
  const { gutter } = page;
  const tall = pageHeight(page) - margin * 2 - gutter * (rows.length - 1);
  const heights = rows.reduce((n, [h]) => n + h, 0);
  const shapes: Point[][] = [];
  let y = margin;
  rows.forEach(([height, widths], r) => {
    const h = (tall * height) / heights;
    const wide = 1 - margin * 2 - gutter * (widths.length - 1);
    const total = widths.reduce((n, w) => n + w, 0);
    let x = margin;
    widths.forEach((width, c) => {
      const w = (wide * width) / total;
      // Neighbours share a gutter, so both lean the same way along it.
      const least = (wide * Math.min(...widths)) / total;
      const lean = (edge: number) => (edge === 0 || edge === widths.length ? 0 : page.slant * Math.min(h * 0.32, least * 0.24) * ((edge + r) % 2 ? 1 : -1));
      const [a, b] = [lean(c), lean(c + 1)];
      shapes.push([[x + a, y], [x + w + b, y], [x + w - b, y + h], [x - a, y + h]]);
      x += w + gutter;
    });
    y += h + gutter;
  });
  return shapes;
}
export function inside([x, y]: Point, shape: readonly Point[]): boolean {
  let hit = false;
  shape.forEach(([ax, ay], i) => {
    const [bx, by] = shape[(i + 1) % shape.length]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  });
  return hit;
}

/** Breaks text into lines no wider than `most`. A word longer than a line keeps a line to itself. */
export function wrap(text: string, most: number, measure: (s: string) => number): string[] {
  return text.split("\n").flatMap((part) => {
    const lines: string[] = [];
    let line = "";
    for (const word of part.split(/\s+/).filter(Boolean)) {
      const longer = line ? `${line} ${word}` : word;
      if (line && measure(longer) > most) { lines.push(line); line = word; } else line = longer;
    }
    return [...lines, line];
  });
}

export type Ink = CanvasRenderingContext2D;
interface Set_ { lines: string[]; font: string; step: number; wide: number; tall: number }
const LETTER = 0.026;

/** Works out the lines of a balloon and the room they take, in page widths. */
export function setBalloon(ink: Ink, b: Balloon): Set_ {
  const em = LETTER * b.size * (b.kind === "sound" ? 2.6 : b.kind === "shout" ? 1.15 : 1);
  const font = b.kind === "sound" ? "400 100px Bangers" : `700 100px "Comic Neue"`;
  ink.save();
  ink.font = b.kind === "thought" ? `italic ${font}` : font;
  const measure = (s: string) => (ink.measureText(s).width / 100) * em;
  const text = b.kind === "sound" || b.kind === "shout" ? b.text.toUpperCase() : b.text;
  // Lines are kept near twice as wide as the block is tall, the shape a balloon wants.
  const area = measure(text) * em * 1.15;
  const lines = b.kind === "sound" ? text.split("\n") : wrap(text, Math.max(em * 5, Math.sqrt(area * (b.kind === "caption" ? 5 : 2.4))), measure);
  const wide = Math.max(em, ...lines.map(measure));
  ink.restore();
  return { lines, font, step: em * 1.12, wide, tall: lines.length * em * 1.12 };
}
/** Half the width and half the height of the whole balloon. */
export function balloonSize(ink: Ink, b: Balloon): Point {
  const { wide, tall, step } = setBalloon(ink, b);
  if (b.kind === "caption") return [wide / 2 + step * 0.45, tall / 2 + step * 0.32];
  if (b.kind === "sound") return [wide / 2 + step * 0.1, tall / 2];
  const loose = b.kind === "shout" ? 1.42 : 1.24;
  return [(wide / 2) * loose + step * 0.42, (tall / 2) * loose + step * 0.42];
}

function outline(ink: Ink, b: Balloon, [rx, ry]: Point): void {
  ink.beginPath();
  if (b.kind === "caption") { ink.rect(b.x - rx, b.y - ry, rx * 2, ry * 2); return; }
  if (b.kind === "speech") { ink.ellipse(b.x, b.y, rx, ry, 0, 0, Math.PI * 2); return; }
  const n = b.kind === "shout" ? 15 : 11;
  for (let i = 0; i <= n; i++) {
    const [a, next] = [(i / n) * Math.PI * 2, ((i + 0.5) / n) * Math.PI * 2];
    if (b.kind === "shout") {
      // Points of uneven length, always the same for the same balloon.
      const far = 1.16 + 0.16 * Math.abs(Math.sin(i * 2.4));
      ink.lineTo(b.x + Math.cos(a) * rx * far, b.y + Math.sin(a) * ry * far);
      ink.lineTo(b.x + Math.cos(next) * rx * 0.96, b.y + Math.sin(next) * ry * 0.96);
    } else {
      const at = (t: number, k: number): Point => [b.x + Math.cos(t) * rx * k, b.y + Math.sin(t) * ry * k];
      if (i === 0) ink.moveTo(...at(a, 0.97));
      else ink.quadraticCurveTo(...at(a - Math.PI / n, 1.26), ...at(a, 0.97));
    }
  }
  ink.closePath();
}

export interface Picture { readonly source: CanvasImageSource; readonly width: number; readonly height: number }

/** Draws a whole page, the same on the screen and in the file. `ink` must be scaled so the page is 1 wide. */
export function drawPage(ink: Ink, page: Page, pictures: ReadonlyMap<string, Picture>): void {
  const tall = pageHeight(page);
  ink.fillStyle = "#fff";
  ink.fillRect(0, 0, 1, tall);
  ink.lineJoin = "round";
  panelShapes(page).forEach((shape, i) => {
    const panel = page.panels[i] ?? EMPTY;
    const picture = panel.shot ? pictures.get(panel.shot) : undefined;
    ink.save();
    ink.beginPath();
    shape.forEach(([x, y]) => ink.lineTo(x, y));
    ink.closePath();
    ink.fillStyle = "#eceeed";
    ink.fill();
    if (picture) {
      const [xs, ys] = [shape.map((p) => p[0]), shape.map((p) => p[1])];
      const [left, top, w, h] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
      const scale = Math.max(w / picture.width, h / picture.height) * panel.zoom;
      const [pw, ph] = [picture.width * scale, picture.height * scale];
      ink.clip();
      ink.drawImage(picture.source, left + (w - pw) / 2 - ((pw - w) / 2) * panel.x, top + (h - ph) / 2 - ((ph - h) / 2) * panel.y, pw, ph);
    }
    ink.restore();
    ink.beginPath();
    shape.forEach(([x, y]) => ink.lineTo(x, y));
    ink.closePath();
    ink.strokeStyle = "#121418";
    ink.lineWidth = 0.0042;
    ink.stroke();
  });
  for (const b of page.balloons) drawBalloon(ink, b);
}

function drawBalloon(ink: Ink, b: Balloon): void {
  const set = setBalloon(ink, b);
  const [rx, ry] = balloonSize(ink, b);
  ink.save();
  ink.strokeStyle = "#121418";
  ink.lineWidth = 0.0066;
  ink.fillStyle = b.kind === "caption" ? "#fdf3c4" : "#fff";
  const tail = b.tail && b.kind !== "sound" && b.kind !== "caption" ? b.tail : null;
  const tailPath = () => {
    const a = Math.atan2(tail!.y - b.y, tail!.x - b.x);
    const base = Math.min(rx, ry) * 0.36;
    ink.beginPath();
    ink.moveTo(b.x - Math.sin(a) * base, b.y + Math.cos(a) * base);
    ink.quadraticCurveTo((b.x + tail!.x) / 2 - Math.sin(a) * base * 0.2, (b.y + tail!.y) / 2 + Math.cos(a) * base * 0.2, tail!.x, tail!.y);
    ink.quadraticCurveTo((b.x + tail!.x) / 2 + Math.sin(a) * base * 0.8, (b.y + tail!.y) / 2 - Math.cos(a) * base * 0.8, b.x + Math.sin(a) * base, b.y - Math.cos(a) * base);
    ink.closePath();
  };
  if (b.kind !== "sound") {
    if (tail && b.kind === "thought") for (const [t, r] of [[0.62, 0.2], [0.82, 0.13], [0.97, 0.08]] as const) {
      const from = Math.min(1, 1 / Math.hypot((tail.x - b.x) / rx || 1e-6, (tail.y - b.y) / ry));
      const k = from + (1 - from) * t;
      ink.beginPath();
      ink.arc(b.x + (tail.x - b.x) * k, b.y + (tail.y - b.y) * k, ry * r, 0, Math.PI * 2);
      ink.stroke();
      ink.fill();
    }
    // Both outlines first and both insides over them, so the tail opens into the balloon.
    const pointed = tail && b.kind !== "thought";
    if (pointed) { tailPath(); ink.stroke(); }
    outline(ink, b, [rx, ry]);
    ink.stroke();
    if (pointed) { tailPath(); ink.fill(); }
    outline(ink, b, [rx, ry]);
    ink.fill();
  }
  ink.translate(b.x, b.y);
  if (b.kind === "sound") ink.rotate(-0.12);
  // Text is set at 100 pixels and shrunk, because browsers do not draw tiny fonts well.
  const em = set.step / 1.12;
  ink.scale(em / 100, em / 100);
  ink.font = b.kind === "thought" ? `italic ${set.font}` : set.font;
  ink.textAlign = "center";
  ink.textBaseline = "middle";
  set.lines.forEach((line, i) => {
    const y = (i - (set.lines.length - 1) / 2) * 112 + 4;
    if (b.kind === "sound") {
      ink.lineJoin = "round";
      ink.strokeStyle = "#121418";
      ink.lineWidth = 16;
      ink.strokeText(line, 0, y);
      ink.fillStyle = "#e0523f";
    } else ink.fillStyle = "#121418";
    ink.fillText(line, 0, y);
  });
  ink.restore();
}
