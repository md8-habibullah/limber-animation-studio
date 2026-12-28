/* Small drawings in one style: lines two units thick on a field of 24, with one filled part each. */
const SVG = "http://www.w3.org/2000/svg";
const LINES = {
  pose: "M12 7V13M12 9L6 12M12 9L17 5M12 13L8 20M12 13L16 20|c12 4.5 2",
  between: "M4 18C8 18 9 6 13 6S18 12 20 12M4 6V18M20 6V18|c12 7 2",
  shape: "M4 7H20M4 12H20M4 17H20|c8 7 2.2 c15 12 2.2 c10 17 2.2",
  weight: "M12 4V8M7 8H17L20 20H4Z|c12 4 1.8",
  join: "M3 9H11V15H3ZM13 9H21V15H13Z|c12 12 1.8",
  fall: "M4 20H20M6 16L11 13L16 16M11 13L14 8M14 8L18 10|c16 5.5 2",
  hold: "M5 19L17 7M14 4L20 10M7 14L10 17|c5 19 2",
  direct: "M5 19C5 12 12 15 12 9S17 5 19 5M16 3L19 5L17 8|c5 19 2",
  surface: "M12 3C8 8 6 11 6 14.5A6 6 0 0 0 18 14.5C18 11 16 8 12 3Z|c14.5 15 1.8",
  face: "M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3M8 14C9.5 17 14.5 17 16 14|c9 10 1.4 c15 10 1.4",
  video: "M3 6H15V18H3ZM15 10L21 7V17L15 14|c9 12 2",
  animals: "M4 20V12L8 10H16L20 6V11L18 13V20M8 20V15H14V20|c18.5 8.5 1.3",
  sprites: "M4 4H20V20H4ZM12 4V20M4 12H20|c8 8 1.8",
  story: "M3 6H21V18H3ZM3 14L9 10L14 14L17 12L21 14|c16 9 1.5",
  comic: "M4 4H20V15H11L7 20V15H4Z|c9 9.5 1.3 c12.5 9.5 1.3 c16 9.5 1.3",
  person: "M5 20C5 15.5 8 13.5 12 13.5S19 15.5 19 20|c12 7.5 3.6",
  star: "M12 4L14.4 9.2L20 9.8L15.8 13.6L17 19.2L12 16.3L7 19.2L8.2 13.6L4 9.8L9.6 9.2Z|",
  close: "M6 6L18 18M18 6L6 18|",
  grip: "|c9 7 1.3 c15 7 1.3 c9 12 1.3 c15 12 1.3 c9 17 1.3 c15 17 1.3",
  eye: "M3 12C6 7 9 5.5 12 5.5S18 7 21 12C18 17 15 18.5 12 18.5S6 17 3 12Z|c12 12 2.6",
  sound: "M4 10H8L13 6V18L8 14H4ZM16 9C17.5 10.5 17.5 13.5 16 15M18.5 6.5C21.5 9.5 21.5 14.5 18.5 17.5|",
} as const;
export type Icon = keyof typeof LINES;

export function icon(name: Icon): SVGSVGElement {
  const [lines, dots] = LINES[name].split("|") as [string, string];
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  if (lines) { const path = document.createElementNS(SVG, "path"); path.setAttribute("d", lines); svg.append(path); }
  for (const dot of dots.split(" c").filter(Boolean)) {
    const [x, y, r] = dot.replace(/^c/, "").split(" ") as [string, string, string];
    const c = document.createElementNS(SVG, "circle");
    c.setAttribute("cx", x); c.setAttribute("cy", y); c.setAttribute("r", r);
    svg.append(c);
  }
  return svg;
}
