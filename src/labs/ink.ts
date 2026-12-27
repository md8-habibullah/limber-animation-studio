export const STYLES = { plain: "As on the stage", wash: "Ink and grey wash", dots: "Ink and dots", flat: "Ink and flat color", line: "Lines only" } as const;
export type Style = keyof typeof STYLES;

export interface InkOptions {
  readonly style: Exclude<Style, "plain">;
  /** Thickness of the lines, in pixels of the picture given. */
  readonly line: number;
  /** Gap between dots, in pixels of the picture given. */
  readonly dot: number;
}

/** Share of ink on the paper for each band of light, from lit to shadow. */
const BANDS = [[0.6, 0], [0.36, 0.22], [0.16, 0.5], [0, 0.85]] as const;
const bandOf = (light: number) => BANDS.find(([from]) => light >= from)![1];

/**
 * Redraws a rendered picture as ink. `normals` holds which way each surface faces and `depth` how
 * near it is; a line goes where either breaks. All are RGBA, row by row, and the same size.
 */
export function inkPicture(color: Uint8ClampedArray, normals: Uint8ClampedArray, depth: Uint8ClampedArray, width: number, height: number, set: InkOptions): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * height * 4);
  const near = new Float32Array(width * height);
  for (let i = 0; i < near.length; i++) near[i] = (depth[i * 4]! + depth[i * 4 + 1]! / 256) / 255;
  const lines = new Uint8Array(width * height);
  const breaks = (a: number, b: number) => {
    const turned = Math.abs(normals[a * 4]! - normals[b * 4]!) + Math.abs(normals[a * 4 + 1]! - normals[b * 4 + 1]!) + Math.abs(normals[a * 4 + 2]! - normals[b * 4 + 2]!);
    return turned > 120 || Math.abs(near[a]! - near[b]!) > 0.012;
  };
  for (let y = 0; y + 1 < height; y++)
    for (let x = 0; x + 1 < width; x++) {
      const i = y * width + x;
      if (breaks(i, i + width + 1) || breaks(i + 1, i + width)) lines[i] = 1;
    }
  const reach = Math.max(0, (set.line - 1) / 2);
  const span = Math.ceil(reach);
  const brush: [number, number][] = [];
  for (let y = -span; y <= span; y++) for (let x = -span; x <= span; x++) if (x * x + y * y <= reach * reach + 0.3) brush.push([x, y]);

  const turn = Math.SQRT1_2;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const solid = color[i + 3]! / 255;
      if (!solid) continue;
      const [r, g, b] = [color[i]! / 255 / solid, color[i + 1]! / 255 / solid, color[i + 2]! / 255 / solid];
      const shade = set.style === "line" ? 0 : bandOf(0.3 * r + 0.59 * g + 0.11 * b);
      let [pr, pg, pb] = [1, 1, 1];
      if (set.style === "wash") pr = pg = pb = 1 - shade * 0.8;
      else if (set.style === "dots" && shade) {
        // Rows of dots at 45 degrees, as on newsprint. The dot grows with the shade.
        const u = (((x * turn + y * turn) / set.dot) % 1 + 1) % 1 - 0.5;
        const v = (((x * turn - y * turn) / set.dot) % 1 + 1) % 1 - 0.5;
        if (shade > 0.8 || u * u + v * v < shade / Math.PI) pr = pg = pb = 0.08;
      } else if (set.style === "flat") {
        const top = Math.max(r, g, b, 0.8);
        const lit = 1 - shade * 0.62;
        [pr, pg, pb] = [r, g, b].map((c) => (c / top) * lit * 0.55 + (c / top) ** 0.5 * lit * 0.45) as [number, number, number];
      }
      out[i] = pr * 255;
      out[i + 1] = pg * 255;
      out[i + 2] = pb * 255;
      out[i + 3] = color[i + 3]!;
    }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!lines[y * width + x]) continue;
      for (const [dx, dy] of brush) {
        const [px, py] = [x + dx, y + dy];
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        out.set([18, 20, 24, 255], (py * width + px) * 4);
      }
    }
  return out;
}
