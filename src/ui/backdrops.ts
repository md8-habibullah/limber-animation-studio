/** What can lie behind a scene. */
export const BACKDROPS = {
  desk: { name: "Plain", sky: ["#4b5259", "#4b5259"], ground: null },
  white: { name: "White", sky: ["#ffffff", "#ffffff"], ground: null },
  day: { name: "Day", sky: ["#8fc1e3", "#e6f1f5"], ground: "#c9c7a8" },
  dusk: { name: "Dusk", sky: ["#4c4f7c", "#f0a676"], ground: "#6d5a5c" },
  night: { name: "Night", sky: ["#0f1628", "#33405f"], ground: "#1e2636" },
  clear: { name: "None, see-through", sky: null, ground: null },
} as const;
export type Backdrop = keyof typeof BACKDROPS;
/** Paints the sky of a backdrop. */
export function paintSky(ink: CanvasRenderingContext2D, w: number, t: number, which: Backdrop): void {
  const { sky } = BACKDROPS[which];
  if (!sky) return;
  const fade = ink.createLinearGradient(0, 0, 0, t * 0.75);
  fade.addColorStop(0, sky[0]);
  fade.addColorStop(1, sky[1]);
  ink.fillStyle = fade;
  ink.fillRect(0, 0, w, t);
}
