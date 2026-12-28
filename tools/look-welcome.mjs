/*
 * Opens Limber as somebody who has never seen it: the welcome, the look around and the first animation, with the page loaded
 * again in the middle, storage that is damaged and storage that is blocked. It only clicks, so it can also look at a finished build.
 *   npm run look-welcome -- <folder for pictures> [address]
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { withPages } from "./browser.mjs";

const out = resolve(process.argv[2] ?? "look");
const address = process.argv[3] ?? "http://127.0.0.1:5190/";
mkdirSync(out, { recursive: true });
const began = Date.now();
let wrong = 0;
const expect = (what, good, seen = "") => { if (!good) wrong++; console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(5)} s  ${good ? "ok  " : "FAIL"} ${what}${good ? "" : `  (${typeof seen === "string" ? seen : JSON.stringify(seen)})`}`); };

await withPages(address, { guided: true, atOnce: 1, limit: Number(process.env.LIMBER_SECONDS ?? 100) * 1000 }, [async (page) => {
  const ready = () => page.until("document.body?.dataset.ready", "the studio", 40_000);
  const again = async () => { await page.run("window.old = true"); page.run("location.reload()").catch(() => {}); await page.wait(400); for (let n = 0; n < 100; n++) { if (await page.run("return !window.old").catch(() => false)) break; await page.wait(100); } await ready(); await page.drawn(); };
  const fresh = async (kept = null) => { await page.run(`localStorage.clear(); ${kept === null ? "" : `localStorage.setItem("limber.guided", ${JSON.stringify(kept)});`} await new Promise((ok) => { const q = indexedDB.deleteDatabase("limber"); q.onsuccess = q.onerror = q.onblocked = ok; });`); await again(); };
  /** What a person sees of it. */
  const seen = () => page.run("const g = document.querySelector('.guide:popover-open'); return { welcome: Boolean(document.querySelector('.welcome[open]')), title: g?.querySelector('h2').textContent ?? '', at: g?.querySelector('small')?.textContent ?? '', kept: localStorage.getItem('limber.guided') };");
  const inside = (what) => page.run(`const r = document.querySelector(${JSON.stringify(what)}).getBoundingClientRect(); return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;`);
  const way = (name) => page.run(`const r = [...document.querySelectorAll('.welcome li button')].find((b) => b.textContent.startsWith(${JSON.stringify(name)})).getBoundingClientRect(); return [r.x + 60, r.y + r.height / 2];`).then((at) => page.click(...at));
  let s;

  await ready(); await page.drawn();
  expect("somebody new is welcomed", (s = await seen()).welcome && await inside(".welcome"), s);
  expect("the character moves beside it", await page.run("const f = () => document.querySelector('.bar input').value; const a = f(); for (let n = 0; n < 50 && f() === a; n++) await new Promise((ok) => setTimeout(ok, 100)); return f() !== a;"));
  await page.shot(`${out}/welcome.png`);
  await again();
  expect("it is still there after loading the page again", (s = await seen()).welcome, s);
  await page.press("Skip", ".welcome"); await page.drawn();
  expect("Skip puts it away and says where to find it", !(s = await seen()).welcome && await page.run("return document.querySelector('.note').textContent.includes('Help')"), s);
  await again();
  expect("and it stays away", !(s = await seen()).welcome && !s.title && s.kept === "yes", s);
  await page.press("Help", ".top"); await page.press("Welcome: ways to begin", ".menu"); await page.drawn();
  expect("Help brings it back", (s = await seen()).welcome, s);
  await page.key("Escape"); await page.drawn();
  expect("Escape skips it too", !(s = await seen()).welcome && s.kept === "yes", s);

  await fresh();
  await way("Show me around"); await page.wait(400);
  expect("the look around begins", (s = await seen()).title === "A look around" && s.at === "1 of 6", s);
  await page.shot(`${out}/tour-1.png`);
  for (const n of [2, 3]) { await page.press("Next", ".guide"); await page.wait(350); expect(`stop ${n} is inside the window, with its frame`, (s = await seen()).at === `${n} of 6` && await inside(".guide") && await inside(".guide-marks .frame"), s); await page.shot(`${out}/tour-${n}.png`); }
  await again();
  expect("after loading again it goes on at the same stop", (s = await seen()).at === "3 of 6" && !s.welcome, s);
  await page.press("Back", ".guide");
  expect("Back goes back", (s = await seen()).at === "2 of 6", s);
  for (const n of [3, 4, 5, 6]) { await page.press("Next", ".guide"); await page.wait(350); if (!await inside(".guide") || !await inside(".guide-marks .frame")) expect(`stop ${n} is inside the window`, false); await page.shot(`${out}/tour-${n}.png`); }
  await page.press("Next", ".guide"); await page.drawn();
  expect("the end offers the first animation", await page.run("return document.querySelector('.guide').textContent.includes('Make my first animation')"));
  await page.shot(`${out}/tour-end.png`);
  await page.press("Make my first animation", ".guide"); await page.drawn();
  expect("which begins", (s = await seen()).title === "Your first animation" && s.at === "1 of 7", s);
  const mark = () => page.run("const r = document.querySelector('.guide-marks i').getBoundingClientRect(); return [r.x + 12, r.y + 12];");
  const step = (n) => page.until(`document.querySelector('.guide small')?.textContent === '${n} of 7'`, `step ${n}`);
  await page.press("Play", ".bar"); await page.wait(200); await page.press("Pause", ".bar"); await step(2);
  await page.press("Move", ".tools"); await step(3); await page.wait(200);
  await page.shot(`${out}/first-3.png`);
  await page.click(...await mark()); await step(4);
  await again();
  expect("after loading again it returns to what the next step needs", ["2 of 7", "3 of 7"].includes((s = await seen()).at), s);
  if (s.at === "2 of 7") { await page.press("Move", ".tools"); await step(3); }
  await page.wait(200); await page.click(...await mark()); await step(4); await page.wait(200);
  // The number lies beside the tip of the arrow, which begins at the hand.
  const [x, y] = await mark();
  await page.drag([x - 30, y + 10], [x - 30, y - 66]); await step(5);
  expect("the arm can be lifted", true);
  await again();
  expect("and the step after it is still the next one", (s = await seen()).at === "5 of 7", s);
  await page.press("Skip", ".guide"); await page.drawn(); await again();
  expect("Skip ends the steps for good", !(s = await seen()).title && !s.welcome && s.kept === "yes", s);

  await fresh();
  await way("Bring in my character"); await page.drawn();
  expect("bringing in a character opens the place for it, with its steps", (s = await seen()).title === "Bring in your character" && await page.run("return document.querySelector('.library [role=tab][aria-selected=true]').textContent === 'Characters'"), s);
  await fresh();
  await way("Start from a video"); await page.drawn();
  expect("so does a video", (s = await seen()).title === "Turn a film into an animation" && await page.run("return document.querySelector('.rail [aria-current=page]').textContent === 'Video'"), s);

  for (const kept of ["{", "null", "7", '{"part":"tour","step":-4}', '{"part":"tour","step":99}', '{"part":"first","step":"x"}']) {
    await fresh(kept);
    s = await seen();
    expect(`what is damaged (${kept}) breaks nothing`, s.welcome || Boolean(s.at), s);
  }
  await fresh("yes");
  expect("whoever finished it with an earlier version is left alone", !(s = await seen()).welcome && !s.title, s);

  await page.run("localStorage.clear()");
  const { identifier } = await page.call("Page.addScriptToEvaluateOnNewDocument", { source: "for (const n of ['getItem', 'setItem', 'removeItem']) Storage.prototype[n] = () => { throw new DOMException('blocked', 'SecurityError'); };" });
  await again();
  expect("a browser that keeps nothing still shows it", await page.run("return Boolean(document.querySelector('.welcome[open]'))"));
  await page.press("Skip", ".welcome"); await page.drawn();
  expect("and lets it be skipped", await page.run("return !document.querySelector('.welcome[open]')"));
  await page.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });

  await page.call("Emulation.setDeviceMetricsOverride", { width: 1000, height: 600, deviceScaleFactor: 1, mobile: false });
  await fresh();
  expect("it fits a small window", (await seen()).welcome && await inside(".welcome"));
  await page.shot(`${out}/welcome-small.png`);
  await way("Show me around");
  for (let n = 1; n <= 6; n++) { await page.wait(300); if (!await inside(".guide")) expect(`stop ${n} fits a small window`, false); await page.press("Next", ".guide"); }
  expect("and so does the look around", true);
  await page.press("Not now", ".guide");
  expect("nothing went wrong on the page", !page.problems.length, page.problems.slice(0, 5).join("\n"));
}]);
console.log(wrong ? `${wrong} wrong` : "All good");
process.exitCode = wrong ? 1 : 0;
