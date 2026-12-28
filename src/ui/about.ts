import { desktop } from "./computer";
import { h, percent, showBox } from "./dom";
import type { Studio } from "./studio";

/* Which copy of Limber this is, where the work is kept, and the way to a newer one. */

declare const LIMBER_VERSION: string;
export const VERSION: string = desktop?.about.version ?? LIMBER_VERSION;
const PAGE = "https://github.com/md8-habibullah/limber-animation-studio";

export function showAbout(studio: Studio): void {
  if (document.querySelector("dialog[open]")) return;
  const link = (text: string, to: string) => h("a", { href: to, target: "_blank", rel: "noopener" }, text);
  const news = h("div", { class: "tool-part", role: "status" });
  const look = h("button", { onclick: () => void studio.attempt(async () => {
    look.disabled = true;
    try {
      const newer = await desktop!.ask("newer", null);
      if (!newer) { news.replaceChildren(h("p", {}, "This is the newest version.")); return; }
      if (!newer.itself) {
        const then = newer.from.endsWith(".dmg") ? "Open it, and drag Limber to Applications in place of the old one." : newer.from.endsWith(".deb") ? "Open it, and it is installed in place of this one." : "Use the new file in place of the old one.";
        news.replaceChildren(h("p", {}, `Version ${newer.version} is there (${Math.round(newer.size / 1e6)} MB). ${then} Your work stays.`), h("p", {}, link("Download it", newer.from), ", ", link("what is new", `${PAGE}/releases/latest`)));
        return;
      }
      const go = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
        go.disabled = true;
        desktop!.onfetch((done) => { go.textContent = `Fetching it, ${percent(done)}`; });
        try { await desktop!.ask("update", null); go.textContent = "Starting the installer"; } catch (error) { go.disabled = false; go.textContent = "Install it now"; throw error; }
      }) }, "Install it now");
      news.replaceChildren(h("p", {}, `Version ${newer.version} is there (${Math.round(newer.size / 1e6)} MB). Limber closes, installs it and opens again as it was.`), h("div", { class: "buttons" }, go, link("What is new", `${PAGE}/releases/latest`)));
    } finally { look.disabled = false; }
  }) }, "Look for a new version");
  const box: HTMLDialogElement = showBox({ class: "box", "aria-label": "About Limber", onclick: (e: Event) => { if (e.target === box) box.close(); } },
    h("h2", {}, `Limber ${VERSION}`),
    h("p", {}, desktop ? "Your work is stored on this computer, a moment after each change. Limber goes to the internet only when you press the button below." : "This is the browser version. Your work is stored in this browser, a moment after each change. Nothing is sent anywhere."),
    desktop && h("div", { class: "buttons" }, look), news,
    h("p", { class: "hint" }, link("Limber's page", PAGE), ", ", link("licences of what is in it", desktop ? `${PAGE}/blob/main/public/licenses.txt` : "licenses.txt"), ", ", link("privacy", `${PAGE}/blob/main/PRIVACY.md`)),
    h("div", { class: "buttons end" }, h("button", { class: "primary", autofocus: true, onclick: () => box.close() }, "Done")));
}
