/* Turns the pages of the manual into HTML: headings, lists, tables, pictures, links and code. Nothing else is in them. */

const safe = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** The name of a heading in a link, as GitHub makes it. */
export const anchorOf = (heading: string): string => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");

export interface Links {
  /** Where a picture is. */
  readonly picture: (path: string) => string;
  /** What a link to another page of the manual, or elsewhere, becomes. */
  readonly page: (to: string) => string;
}
function inline(text: string, links: Links): string {
  // Code and links are put aside first, so that signs inside them stay as they are.
  const kept: string[] = [];
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`;
  const out = text
    .replace(/`([^`]+)`/g, (_, code: string) => keep(`<code>${safe(code)}</code>`))
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt: string, path: string) => keep(/\.(mp4|webm)$/.test(path) ? `<video src="${safe(links.picture(path))}" controls muted loop playsinline aria-label="${safe(alt)}"></video>` : `<img src="${safe(links.picture(path))}" alt="${safe(alt)}" loading="lazy">`))
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, name: string, to: string) => { const inner = inline(name, links); return keep(`<a href="${safe(links.page(to))}"${/^https?:/.test(to) ? ' target="_blank" rel="noopener"' : ""}>${inner}</a>`); });
  let html = safe(out).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|\s)\*([^*]+)\*/g, "$1<em>$2</em>");
  while (/\u0000\d+\u0000/.test(html)) html = html.replace(/\u0000(\d+)\u0000/g, (_, n: string) => kept[Number(n)]!);
  return html;
}

export function markdown(source: string, links: Links): string {
  const lines = source.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/);
  const say = (t: string) => inline(t, links);
  const block = (from: number, to: number): string => {
    const out: string[] = [];
    let i = from;
    while (i < to) {
      const line = lines[i]!;
      if (!line.trim()) { i++; continue; }
      const heading = /^(#{1,4})\s+(.*)/.exec(line);
      if (heading) { const n = heading[1]!.length; out.push(`<h${n} id="${anchorOf(heading[2]!)}">${say(heading[2]!)}</h${n}>`); i++; continue; }
      if (line.startsWith("```")) {
        const end = lines.findIndex((l, n) => n > i && l.startsWith("```"));
        out.push(`<pre><code>${safe(lines.slice(i + 1, end < 0 ? to : end).join("\n"))}</code></pre>`);
        i = (end < 0 ? to : end) + 1;
        continue;
      }
      if (line.startsWith("|")) {
        const rows: string[][] = [];
        for (; i < to && lines[i]!.startsWith("|"); i++) rows.push(lines[i]!.replace(/^\||\|\s*$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|")));
        const [head, , ...body] = rows;
        const row = (cells: string[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${say(c)}</${tag}>`).join("")}</tr>`;
        out.push(`<div class="table"><table>${head!.some(Boolean) ? `<thead>${row(head!, "th")}</thead>` : ""}<tbody>${body.map((r) => row(r, "td")).join("")}</tbody></table></div>`);
        continue;
      }
      if (line.startsWith(">")) {
        const start = i;
        while (i < to && lines[i]!.startsWith(">")) { lines[i] = lines[i]!.replace(/^>\s?/, ""); i++; }
        out.push(`<blockquote>${block(start, i)}</blockquote>`);
        continue;
      }
      const item = /^(\s*)([-*]|\d+\.)\s+/.exec(line);
      if (item) {
        const deep = item[1]!.length;
        const numbered = /\d/.test(item[2]!);
        const items: string[] = [];
        const start = numbered ? parseInt(item[2]!, 10) : 1;
        while (i < to) {
          const next = /^(\s*)([-*]|\d+\.)\s+/.exec(lines[i]!);
          if (!next || next[1]!.length !== deep || /\d/.test(next[2]!) !== numbered) break;
          // Everything that is indented under it belongs to it.
          const width = next[0].length;
          lines[i] = lines[i]!.slice(width);
          let end = i + 1;
          while (end < to && (/^\s+\S/.test(lines[end]!) || (!lines[end]!.trim() && end + 1 < to && /^\s+\S/.test(lines[end + 1]!)))) { lines[end] = lines[end]!.replace(new RegExp(`^\\s{1,${width}}`), ""); end++; }
          items.push(`<li>${block(i, end).replace(/^<p>([\s\S]*?)<\/p>/, "$1")}</li>`);
          i = end;
          if (!lines[i]?.trim() && /^(\s*)([-*]|\d+\.)\s+/.test(lines[i + 1] ?? "")) i++;
        }
        out.push(numbered ? `<ol${start > 1 ? ` start="${start}"` : ""}>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
        continue;
      }
      const text: string[] = [];
      while (i < to && lines[i]!.trim() && !/^(#{1,4}\s|```|\||>|\s*([-*]|\d+\.)\s)/.test(lines[i]!)) text.push(lines[i++]!.trim());
      if (text.length) out.push(`<p>${say(text.join(" "))}</p>`); else i++;
    }
    return out.join("\n");
  };
  return block(0, lines.length);
}
