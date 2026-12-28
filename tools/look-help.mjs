/* The parts of the walkthrough about help inside the app: the guide for newcomers, the steps behind "How to", and the hints. `look.mjs` runs them. */
import { statSync } from "node:fs";

/** What a step points at only once there is something to decide, to click or to drag. */
const LATER = /^(Face|Video|Hold|Comic|Weight|Shape|Fall|Animals|Join|My animations|Poses|keys) /;

export function help({ out, file }) {
  const mark = (page) => page.run("const m = document.querySelector('.guide-marks i'); if (!m) return null; const r = m.getBoundingClientRect(); return { n: m.dataset.n, x: r.x + 12, y: r.y + 12 };");
  const title = (page) => page.run("return document.querySelector('.guide:popover-open h2')?.textContent ?? ''");
  return {
    "the guide for newcomers": async ({ page, expect }) => {
      await page.run("limber.set({ simple: true })");
      await page.press("Help", ".top");
      await page.press("Your first animation, step by step", ".menu");
      const step = async (n, what, act) => {
        await page.until(`document.querySelector('.guide-marks i')?.dataset.n === '${n}'`, `mark ${n}`);
        await page.drawn();
        const at = await mark(page);
        await act(at);
        expect(`${n}. ${what}`, true);
      };
      const near = async (at, label) => page.run(`const b = [...document.querySelectorAll('button')].find((b) => b.checkVisibility() && b.textContent.trim() === ${JSON.stringify(label)}).getBoundingClientRect(); return Math.abs(b.x + b.width / 2 - ${at.x}) < 4 && ${at.y} > b.y - 14 && ${at.y} < b.bottom + 14;`);
      await step(1, "Play has the first mark", async (at) => { expect("the mark is on the middle of Play", await near(at, "Play")); await page.press("Play", ".bar"); await page.until("limber.studio.playing"); await page.press("Pause", ".bar"); });
      await step(2, "Move", async (at) => { expect("the mark is on the middle of Move", await near(at, "Move")); await page.press("Move", ".tools"); });
      await step(3, "a click on the mark takes the hand", async (at) => { await page.click(at.x, at.y); await page.until("limber.studio.selected === limber.studio.body.find('hand_l')", "the hand to be picked"); });
      await step(4, "the green arrow lifts the arm", async () => {
        const hand = await page.run("return limber.view.placeOf(limber.studio.body.find('hand_l'))");
        await page.drag([hand.x, hand.y - 34], [hand.x, hand.y - 110]);
        await page.until("limber.studio.spots.length", "a key");
      });
      await step(5, "Play again", async () => { await page.press("Play", ".bar"); });
      await step(6, "Save", async () => { await page.press("Save", ".top"); await page.name("My first"); });
      await step(7, "Export", async (at) => {
        expect("the mark is on the middle of Export", await near(at, "Export"));
        await page.press("Export", ".top");
        await page.drawn();
        expect("opening the box is not the end", (await page.run("return Boolean(document.querySelector('.guide .track'))")));
        const name = await page.run("return new Promise((ok) => { const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) ok(this.download); click.call(this); }; document.querySelector('#export-box .primary').click(); })");
        const path = await file(page, name);
        expect("a file came out", statSync(path).size > 10_000, name);
      });
      await page.until("document.querySelector('.guide').textContent.includes('Done.')", "the end of the guide");
      await page.shot(`${out}/help-guide-end.png`);
      expect("nobody is asked again", (await page.run("return localStorage.getItem('limber.guided')")) === "yes");
    },
    "steps and hints everywhere": async ({ page, expect }) => {
      // Something on the timeline and in the lists, so that there is something to point at.
      await page.run("const { studio } = limber; studio.openClip('Walk_Loop'); studio.select(studio.body.find('hand_l')); limber.timeline.keySelected();");
      const missing = [], silent = [];
      const look = async (name, within) => {
        // The pointer still rests on what was pressed, whose words are in the bubble now.
        await page.hover(3, 300);
        await page.drawn();
        const [title, gone] = await page.run(`const { CARDS, elementAt } = await import('/src/ui/guide.ts'); const c = CARDS[${JSON.stringify(name)}];
          return [c.title, c.steps.flatMap((s, i) => (typeof s.at === 'string' && !elementAt(s.at) ? [i + 1 + ' ' + s.at] : []))];`);
        const shown = await page.run("return document.querySelector('.guide:popover-open h2')?.textContent ?? ''");
        if (shown !== title) missing.push(`${name} shows "${shown}"`);
        missing.push(...gone.map((g) => `${name} ${g}`));
        silent.push(...(await page.run(`const { wordsOn, controlAt, labelOf } = await import('/src/ui/hints.ts'); const out = new Set();
          for (const el of document.querySelectorAll(${JSON.stringify(within)})) if (el.checkVisibility() && el.matches('button, select, input, summary, .dial') && !el.closest('.rows, .parts, .tree, .guide, .menu, .dock-head')) { const c = controlAt(el); if (c && !wordsOn(c)) out.add(labelOf(c) || c.outerHTML.slice(0, 80)); }
          return [...out];`)).map((l) => `${name}: ${l}`));
      };
      const how = (panel) => page.run(`document.querySelector('[data-panel=${panel}] .how').click()`);
      await how("tools");
      for (const tool of await page.run("return [...document.querySelectorAll('.rail button')].map((b) => b.textContent)")) {
        await page.press(tool, ".rail");
        await page.run("for (const d of document.querySelectorAll('.tool-body details')) d.open = true");
        await look(tool, ".tool-body *, .tools > * *");
      }
      await page.press("Pose", ".rail");
      await how("library");
      for (const tab of ["Library", "My animations", "Poses", "Characters"]) { await page.press(tab, ".library"); await look(tab, ".library *"); }
      await how("time");
      for (const [sheet, text] of [["keys", "Keys"], ["curves", "Curves"], ["strips", "Strips"]]) { await page.press(text, ".timeline"); await look(sheet, ".timeline *, .top *"); }
      await page.press("Keys", ".timeline");
      await page.press("Animate", ".top");
      await page.drawn();
      if (await page.run("return Boolean(document.querySelector('[data-panel=joints] .how'))")) { await how("joints"); await look("joints", ".joints *"); }
      await page.press("Setup", ".top");
      await page.drawn();
      expect("Setup shows the characters, and steps of a panel that is gone are put away", await page.run("return document.querySelector('.library [role=tab][aria-selected=true]').textContent === 'Characters' && !document.querySelector('.guide:popover-open')"));
      await page.press("Browse", ".top");
      await page.drawn();
      expect("Browse shows the library again", await page.run("return document.querySelector('.library [role=tab][aria-selected=true]').textContent === 'Library'"));
      await how("tools");
      const wrong = missing.filter((m) => !LATER.test(m));
      expect("every number has its place", !wrong.length, wrong.join("; "));
      if (process.env.DBG) console.log("only later:", missing.join("\n"));
      expect("every control says what it does", !silent.length, silent.join("; "));
      expect("closing takes the numbers away", await page.run("document.querySelector('.guide [aria-label=Close]').click(); return !document.querySelector('.guide-marks:popover-open')"));
    },
    "a hint beside the pointer": async ({ page, expect }) => {
      const over = async (code) => {
        const at = await page.run(`const r = (${code}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];`);
        await page.hover(3, 300);
        await page.wait(80);
        await page.hover(...at);
        await page.until("document.querySelector('.bubble:popover-open')", "the hint", 4000);
        return page.run("const b = document.querySelector('.bubble'), r = b.getBoundingClientRect(); return { text: b.querySelector('span').textContent, key: b.querySelector('.keycaps')?.textContent ?? '', inside: r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };");
      };
      const button = (text, within = "") => `[...document.querySelectorAll('${within} button')].find((b) => b.checkVisibility() && b.textContent.trim() === '${text}')`;
      const play = await over("document.querySelector('.bar .play')");
      expect("Play says its key", play.key === "Space" && play.inside, JSON.stringify(play));
      const redo = await over(button("Redo", ".top"));
      expect("a button that is off says why", redo.text.length > 5 && redo.inside, redo.text);
      const comic = await over(button("Comic", ".rail"));
      expect("the lowest tool keeps its hint inside the window", comic.inside, comic.text);
      const save = await over(button("Export", ".top"));
      expect("the button in the corner too", save.inside, save.text);
      await page.press("Shape", ".rail");
      await page.wait(700);
      expect("a press is not followed by a hint over what it opened", await page.run("return !document.querySelector('.bubble:popover-open')"));
      await page.hover(3, 300);
      await page.wait(150);
      expect("it goes away with the pointer", await page.run("return !document.querySelector('.bubble:popover-open') && !document.querySelector('[data-tip]')"));
      expect("nothing is open by itself", (await title(page)) === "");
    },
  };
}
