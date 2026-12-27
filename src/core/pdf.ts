export interface PdfPage {
  readonly jpeg: Uint8Array;
  /** Size of the picture in pixels. */
  readonly width: number;
  readonly height: number;
  /** Width of the printed page. Its height follows from the picture. */
  readonly inches: number;
}

/** A PDF with one full-page picture on each page. */
export function pdfOf(pages: readonly PdfPage[]): Uint8Array {
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  let length = 0;
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? text.encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const starts: number[] = [];
  const object = (n: number, head: string, stream?: Uint8Array) => {
    starts[n] = length;
    add(`${n} 0 obj\n${head}\n`);
    if (stream) { add("stream\n"); add(stream); add("\nendstream\n"); }
    add("endobj\n");
  };
  add("%PDF-1.4\n");
  add(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    const w = (p.inches * 72).toFixed(2);
    const h = ((p.inches * 72 * p.height) / p.width).toFixed(2);
    const draw = text.encode(`q ${w} 0 0 ${h} 0 0 cm /P Do Q`);
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    object(n + 1, `<< /Length ${draw.length} >>`, draw);
    object(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const table = length;
  add(`xref\n0 ${starts.length}\n0000000000 65535 f \n${starts.slice(1).map((s) => `${String(s).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${starts.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
