/* Opens the running app and runs the steps of a small script in it, to look at one thing quickly. Run: node tools/peek.mjs <script.mjs> <folder for pictures> */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { withPage } from "./browser.mjs";

const { default: steps, size = {} } = await import(pathToFileURL(resolve(process.argv[2])).href);
const out = resolve(process.argv[3] ?? ".");
await withPage(process.env.LIMBER_URL ?? "http://127.0.0.1:5190/", { limit: 100_000, ...size }, async (page) => {
  await page.until("window.limber && document.querySelector('.rail button')", "the app");
  await page.drawn();
  try { await steps(page, out); } finally { if (page.problems.length) console.log("Said by the page:\n" + page.problems.slice(0, 12).join("\n")); }
});
