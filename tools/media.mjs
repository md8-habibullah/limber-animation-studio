/*
 * Rebuilds the film, the loops and the pictures of the README and the public page. See docs/ai/MEDIA.md.
 *
 *   node tools/media.mjs                 everything
 *   node tools/media.mjs shots [name…]   record the app again (needs `npm run dev`, and `npm run pack` for the shot "ai")
 *   node tools/media.mjs loops [name…]   the loops of the README and the page, from the recordings
 *   node tools/media.mjs stills          the poster and the social preview
 *   node tools/media.mjs film            the music and the film
 *
 * Needs ffmpeg, python3 and a Chrome, Edge or Brave (LIMBER_BROWSER). The recordings are kept in
 * LIMBER_MEDIA_WORK, or in the folder for temporary files, so the design can be changed without recording again.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { withPages } from "./browser.mjs";
import { record } from "./media-shots.mjs";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const work = process.env.LIMBER_MEDIA_WORK ?? join(tmpdir(), "limber-media");
const media = at("docs/media");
const site = at("site/about");
const app = process.env.LIMBER_APP ?? "http://127.0.0.1:5190/";
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" });
const size = (path) => `${(statSync(path).size / 1024).toFixed(0)} KB`;

/** The film's music, and how much to turn it up or down to reach -16 LUFS without clipping. */
function music() {
  const wav = join(work, "music.wav");
  execFileSync("python3", ["-I", at("tools/music.py"), wav], { stdio: "inherit" });
  const { stderr } = spawnSync("ffmpeg", ["-hide_banner", "-i", wav, "-af", "loudnorm=print_format=json", "-f", "null", "-"], { encoding: "utf8" });
  const found = JSON.parse(stderr.slice(stderr.lastIndexOf("{"), stderr.lastIndexOf("}") + 1));
  const gain = Math.min(-16 - Number(found.input_i), -1.5 - Number(found.input_tp));
  return { wav, gain: gain.toFixed(2) };
}

/** Opens the page that draws the media and gives it to `job`. */
async function onStage(job) {
  const fonts = [500, 600, 700, 800].map((weight) => `@font-face { font-family: Barlow; font-weight: ${weight}; src: url(data:font/woff2;base64,${readFileSync(at(`node_modules/@fontsource/barlow/files/barlow-latin-${weight}-normal.woff2`)).toString("base64")}); }`).join("\n");
  const shots = join(work, "footage");
  const counts = Object.fromEntries(readdirSync(shots).map((name) => [name, readdirSync(join(shots, name)).length]));
  const html = readFileSync(at("tools/media-stage.html"), "utf8").replace("<style>", () => `<style>\n${fonts}`);
  const stage = join(work, "stage.html");
  writeFileSync(stage, html);
  await withPages(pathToFileURL(stage).href, { width: 1920, height: 1080, limit: 1_800_000, atOnce: 1 }, [async (page) => {
    await page.until("window.draw", "the stage");
    await page.run(`setup(${JSON.stringify({ work: pathToFileURL(work).href, counts })})`);
    await job(page, await page.run("return plan()"));
    for (const p of page.problems) console.log(`     ${p}`);
  }]);
}

/** A screenshot of what the stage shows now. */
async function picture(page, [width, height], format = "jpeg") {
  const { data } = await page.call("Page.captureScreenshot", { format, ...(format !== "png" && { quality: 93 }), clip: { x: 0, y: 0, width, height, scale: 1 } });
  return Buffer.from(data, "base64");
}

async function loops(page, plan, names) {
  for (const [name, { size: box, seconds, fps, quality }] of Object.entries(plan.loops)) {
    if (names.length && !names.includes(name)) continue;
    const folder = join(work, "loop", name);
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    const count = Math.round(seconds * fps);
    let shown;
    for (let n = 0; n < count; n++) {
      if ((await page.run(`return draw(${JSON.stringify(name)}, ${n / (count - 1)})`)) || !shown) shown = await picture(page, box, "png");
      writeFileSync(join(folder, `${String(n).padStart(4, "0")}.png`), shown);
    }
    const out = join(media, `${name}.webp`);
    ffmpeg("-framerate", String(fps), "-i", join(folder, "%04d.png"), "-c:v", "libwebp_anim", "-quality", String(quality), "-compression_level", "6", "-loop", "0", out);
    // What the page shows to people who asked their system for less motion.
    mkdirSync(site, { recursive: true });
    if (name !== "hero") ffmpeg("-i", join(folder, `${String(Math.floor(count * 0.75)).padStart(4, "0")}.png`), "-quality", "80", join(site, `still-${name}.webp`));
    console.log(`ok   ${name}.webp ${size(out)}`);
  }
}

async function stills(page, plan) {
  for (const [name, { size: box }] of Object.entries(plan.stills)) {
    await page.run(`return draw(${JSON.stringify(name)})`);
    const png = join(work, `${name}.png`);
    writeFileSync(png, await picture(page, box, "png"));
    // GitHub takes the social preview as PNG, JPG or GIF under 1 MB; the pages use WebP.
    const out = join(media, name === "social" ? "social.png" : `${name}.webp`);
    if (name === "social") ffmpeg("-i", png, "-vf", "split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a", "-pix_fmt", "pal8", out);
    else ffmpeg("-i", png, "-quality", "82", out);
    console.log(`ok   ${out.slice(media.length + 1)} ${size(out)}`);
  }
}

async function film(page, plan) {
  const { wav, gain } = music();
  const { size: box, seconds } = plan.film;
  const fps = 30;
  const out = join(site, "limber.mp4");
  mkdirSync(site, { recursive: true });
  const encoder = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-i", "-", "-i", wav,
    "-vf", "scale=in_range=full:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-af", `volume=${gain}dB`, "-c:a", "aac", "-b:a", "160k", "-ar", "44100",
    "-t", String(seconds), "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((ok, fail) => encoder.on("close", (code) => (code ? fail(new Error(`ffmpeg ended with ${code}`)) : ok())));
  let shown;
  for (let n = 0; n < Math.round(seconds * fps); n++) {
    if ((await page.run(`return draw("film", ${n / fps})`)) || !shown) shown = await picture(page, box);
    if (!encoder.stdin.write(shown)) await new Promise((ok) => encoder.stdin.once("drain", ok));
    if (n % 150 === 0) console.log(`     film ${Math.round(n / fps)} of ${Math.round(seconds)} s`);
  }
  encoder.stdin.end();
  await done;
  console.log(`ok   site/about/limber.mp4 ${size(out)} (music ${gain} dB)`);
}

const [what = "all", ...names] = process.argv.slice(2);
if (!["all", "shots", "loops", "stills", "film"].includes(what)) throw new Error(`Say shots, loops, stills, film or all, not "${what}".`);
mkdirSync(work, { recursive: true });
mkdirSync(media, { recursive: true });
if ((what === "all" || what === "shots") && !(await record(work, app, names.length ? names : undefined))) process.exit(1);
if (what !== "shots") {
  if (!existsSync(join(work, "footage"))) throw new Error("There are no recordings yet. Run: node tools/media.mjs shots");
  await onStage(async (page, plan) => {
    if (what === "all" || what === "loops") await loops(page, plan, names);
    if (what === "all" || what === "stills") await stills(page, plan);
    if (what === "all" || what === "film") await film(page, plan);
  });
}
