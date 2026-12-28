import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorOf, markdown } from "../src/core/markdown";
import { PAGES } from "../src/ui/pages";

const folder = join(import.meta.dirname, "..", "docs", "manual");
const read = (page: string) => readFileSync(join(folder, `${page}.md`), "utf8");
const headings = (text: string) => [...text.matchAll(/^#{1,4}\s+(.*)$/gm)].map((m) => anchorOf(m[1]!));

describe("the manual", () => {
  it("has every page of its list, and lists every page", () => {
    expect(readdirSync(folder).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort()).toEqual(PAGES.map(([id]) => id).sort());
  });
  it("links only to pages, parts and pictures that are there", () => {
    const wrong: string[] = [];
    for (const [id] of PAGES) {
      const text = read(id);
      for (const [, to] of text.matchAll(/\]\(([^)]+)\)/g)) {
        if (/^https?:/.test(to!)) continue;
        const [path, part] = to!.split("#") as [string, string?];
        if (path && !existsSync(join(folder, path))) { wrong.push(`${id}: ${to}`); continue; }
        if (part && (!path || path.endsWith(".md")) && !headings(readFileSync(path ? join(folder, path) : join(folder, `${id}.md`), "utf8")).includes(part)) wrong.push(`${id}: ${to}`);
      }
    }
    expect(wrong).toEqual([]);
  });
  it("has the part that each place of the app opens", () => {
    const wrong: string[] = [];
    const files = ["main.ts", ...readdirSync(join(import.meta.dirname, "..", "src", "ui")).map((f) => `ui/${f}`)];
    for (const f of files) for (const [, a, b] of readFileSync(join(import.meta.dirname, "..", "src", f), "utf8").matchAll(/(?:"data-help": |help: |dataset\.help = )"([\w-]+)(?:#([\w-]+))?"/g)) {
      if (!PAGES.some(([id]) => id === a) || !existsSync(join(folder, `${a}.md`)) || (b && !headings(read(a!)).includes(b))) wrong.push(`${f}: ${a}#${b ?? ""}`);
    }
    expect(wrong).toEqual([]);
  });
  it("becomes pages with everything in them", () => {
    const html = markdown("# A `b` & c\n\nText with **strong** and [a link](x.md#y).\nSecond line.\n\n1. One\n   ![p](images/p.webp)\n2. Two\n   - in it\n\n| Key | Does |\n|---|---|\n| Ctrl+Z | Un\\|do |\n\n```\n<b>\n```\n", { picture: (p) => `/${p}`, page: (t) => `#${t}` });
    expect(html).toContain('<h1 id="a-b--c">A <code>b</code> &amp; c</h1>');
    expect(html).toContain('<p>Text with <strong>strong</strong> and <a href="#x.md#y">a link</a>. Second line.</p>');
    expect(html).toContain('<ol><li>One');
    expect(html).toContain('<img src="/images/p.webp" alt="p" loading="lazy">');
    expect(html).toMatch(/<li>Two\s*<ul><li>in it<\/li><\/ul><\/li><\/ol>/);
    expect(html).toContain("<td>Un|do</td>");
    expect(html).toContain("<pre><code>&lt;b&gt;</code></pre>");
    for (const [id] of PAGES) if (existsSync(join(folder, `${id}.md`))) expect(markdown(read(id), { picture: (p) => p, page: (t) => t }), id).not.toMatch(/\u0000|\]\(|\*\*/);
  });
});
