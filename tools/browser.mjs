/*
 * Drives a throwaway headless browser over its debugging port, with 3D drawn in software.
 * Set LIMBER_BROWSER to the program of any Chrome, Edge or Brave. Without it, ~/.local/bin/brave-tool is used.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** How many times longer than usual to wait for things, on a computer that is known to be slow. */
export const PATIENCE = Number(process.env.LIMBER_PATIENCE) || 1;

/** Talks to a browser, or to a program built on one, over its debugging address. */
export async function drive(address, { width = 1500, height = 900, guided = false } = {}) {
  const socket = new WebSocket(address);
  const problems = new Map();
  const dialogs = new Map();
  const choosers = new Map();
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = () => fail(new Error("Could not reach the browser.")); });
  let id = 0;
  const waiting = new Map();
  let gone = false;
  const ended = () => { gone = true; for (const { fail } of waiting.values()) fail(new Error("The browser is closed.")); waiting.clear(); };
  socket.onclose = ended;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (waiting.has(m.id)) {
      const { ok, fail } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) fail(new Error(m.error.message));
      else ok(m.result);
    }
    if (m.method === "Page.javascriptDialogOpening") void dialogs.get(m.sessionId)?.();
    if (m.method === "Page.fileChooserOpened") choosers.get(m.sessionId)?.(m.params.backendNodeId);
    if (m.method === "Runtime.exceptionThrown") problems.get(m.sessionId)?.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type))
      problems.get(m.sessionId)?.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(" ")}`);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
    if (gone) { fail(new Error("The browser is closed.")); return; }
    waiting.set(++id, { ok, fail });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const open = async (url) => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", newWindow: true, width, height });
    const page = await attach(targetId);
    await page.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await page.call("Page.navigate", { url });
    return page;
  };
  const attach = async (targetId) => {
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  problems.set(sessionId, []);
  const call = (method, params) => send(method, params, sessionId);
  // A newcomer is asked whether they want to be shown around. The tools know their way.
  if (!guided) await call("Page.addScriptToEvaluateOnNewDocument", { source: "try { localStorage.setItem('limber.guided', 'yes'); } catch {}" });
  await Promise.all([call("Runtime.enable"), call("Page.enable"), call("Emulation.setFocusEmulationEnabled", { enabled: true })]);
  const page = {
    problems: problems.get(sessionId), call, wait,
    close: () => send("Target.closeTarget", { targetId }),
    /** Another window whose address has this in it, such as one that this page opened. */
    async window(word, ms = 8000) {
      for (const end = Date.now() + ms; Date.now() < end; await wait(80)) {
        const found = (await send("Target.getTargets")).targetInfos.find((t) => t.type === "page" && t.targetId !== targetId && t.url.includes(word));
        if (found) return attach(found.targetId);
      }
      throw new Error(`No window opened with "${word}" in its address.`);
    },
    open,
    async run(code) {
      const r = await call("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    /** Waits until the page has drawn what was last asked of it. */
    async drawn() { await wait(110); await page.run("for (let n = 0; n < 3; n++) await new Promise((ok) => requestAnimationFrame(ok));"); },
    async until(test, what = test, ms = 15_000) {
      for (const end = Date.now() + ms * PATIENCE; Date.now() < end; await wait(80)) if (await page.run(`return Boolean(${test})`)) return;
      throw new Error(`Waited too long for: ${what}`);
    },
    async mouse(type, x, y, more = {}) { await call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more }); },
    async hover(x, y) { await page.mouse("mouseMoved", x, y, { button: "none", buttons: 0, clickCount: 0 }); },
    async click(x, y) { await page.hover(x, y); await page.mouse("mousePressed", x, y); await page.mouse("mouseReleased", x, y); },
    async drag(from, to, steps = 8) {
      await page.hover(...from);
      await wait(120);
      await page.mouse("mousePressed", ...from);
      for (let i = 1; i <= steps; i++) await page.mouse("mouseMoved", from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
      await page.mouse("mouseReleased", ...to);
    },
    /** Clicks the first button (or matching element) with this text. */
    async press(text, within = "body") {
      const at = await page.run(`const el = [...document.querySelectorAll(${JSON.stringify(`${within} button, ${within} label, ${within} summary`)})].find((b) => b.textContent.trim() === ${JSON.stringify(text)} && b.offsetParent);
        if (!el) return null; el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 40), r.y + r.height / 2];`);
      if (!at) throw new Error(`There is no "${text}" to press.`);
      await page.click(...at);
    },
    /** Puts away what welcomes somebody new, as they would. */
    async skipWelcome() {
      await page.until("document.querySelector('.welcome[open]')", "the welcome of a first start");
      await page.press("Skip", ".welcome");
      await page.until("!document.querySelector('.welcome[open]')", "the welcome to go");
    },
    async key(key, code = key, modifiers = 0) {
      for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key, code, modifiers, ...(key === "Escape" && { windowsVirtualKeyCode: 27 }), ...(key === "Enter" && { windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) }) });
    },
    async hold(code, key, down) { await call("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", key, code }); },
    /** Chooses from the drop-down with this label. */
    async choose(label, value) {
      const ok = await page.run(`const el = [...document.querySelectorAll("label.pick")].find((l) => l.offsetParent && l.querySelector("span")?.textContent === ${JSON.stringify(label)})?.querySelector("select");
        if (!el) return false; el.value = ${JSON.stringify(value)}; const there = el.value === ${JSON.stringify(value)}; el.dispatchEvent(new Event("change", { bubbles: true })); return there;`);
      if (!ok) throw new Error(`Could not choose "${value}" for ${label}.`);
    },
    /** Gives one file or several to the file button with this label. */
    async upload(label, paths) {
      const { result } = await call("Runtime.evaluate", { expression: `[...document.querySelectorAll("label:has(input[type=file])")].find((l) => (l.querySelector("strong") ?? l).textContent.trim() === ${JSON.stringify(label)})?.querySelector("input")` });
      if (!result.objectId) throw new Error(`No file button named "${label}".`);
      await call("DOM.setFileInputFiles", { files: [paths].flat(), objectId: result.objectId });
    },
    /** Does something that opens the computer's own box for choosing files, and chooses these. */
    async pickFiles(paths, act) {
      await call("Page.setInterceptFileChooserDialog", { enabled: true });
      try {
        const asked = new Promise((ok, fail) => { choosers.set(sessionId, ok); setTimeout(() => fail(new Error("No box for choosing files came up.")), 8000); });
        await act();
        await call("DOM.setFileInputFiles", { files: [paths].flat(), backendNodeId: await asked });
      } finally { choosers.delete(sessionId); await call("Page.setInterceptFileChooserDialog", { enabled: false }); }
    },
    /** Drops files or folders on the page, as from a file manager. */
    async drop(paths, x, y) {
      const data = { items: [], files: [paths].flat(), dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver", "drop"]) await call("Input.dispatchDragEvent", { type, x, y, data });
    },
    /** Fills in the box that asks for a name. */
    async name(text) {
      await page.until("document.querySelector('dialog[open] input[type=text]')", "the box that asks for a name");
      await page.run(`document.querySelector("dialog[open] input[type=text]").value = ${JSON.stringify(text)}; document.querySelector("dialog[open] [type=submit]").click();`);
    },
    async shot(path) { writeFileSync(path, Buffer.from((await call("Page.captureScreenshot", { format: "png" })).data, "base64")); },
  };
  dialogs.set(sessionId, () => call("Page.handleJavaScriptDialog", { accept: true }));
  return page;
  };
  /** The window that is there already. */
  const first = async (ms = 20_000) => {
    for (const end = Date.now() + ms * PATIENCE; Date.now() < end; await wait(100)) {
      const found = (await send("Target.getTargets")).targetInfos.find((t) => t.type === "page");
      if (!found) continue;
      const page = await attach(found.targetId);
      // Without a screen, a window has hardly any size of its own.
      await page.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      return page;
    }
    throw new Error("There is no window.");
  };
  return { socket, send, open, attach, first, ended };
}

/** Runs each job in a window of its own, all in one browser and all at the same time. */
export async function withPages(url, { width = 1500, height = 900, limit = 55_000, downloads = null, atOnce = 7, guided = false } = {}, jobs) {
  const program = process.env.LIMBER_BROWSER ?? join(homedir(), ".local/bin/brave-tool");
  if (!existsSync(program)) throw new Error(`There is no browser at ${program}. Set LIMBER_BROWSER to the program of Chrome, Edge or Brave.`);
  // A profile of its own, so the person's everyday one is never touched.
  const profile = mkdtempSync(join(tmpdir(), "limber-look-"));
  const browser = spawn(program, [
    `--user-data-dir=${profile}`, "--headless=new", "--remote-debugging-port=0", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--no-first-run", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", `--window-size=${width},${height}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  // A script that fails somewhere else must not leave its browser running.
  const stop = () => browser.kill("SIGTERM");
  process.once("exit", stop);
  const timer = setTimeout(() => { console.error("Took too long, closing the browser."); browser.kill("SIGTERM"); }, limit);
  let socket;
  try {
    const address = await new Promise((ok, fail) => {
      let said = "";
      browser.stderr.on("data", (d) => {
        said += d;
        const found = /DevTools listening on (ws:\S+)/.exec(said);
        if (found) ok(found[1]);
      });
      browser.on("exit", () => fail(new Error(`The browser closed early. ${said.slice(-400)}`)));
    });
    const driver = await drive(address, { width, height, guided });
    ({ socket } = driver);
    // Whoever still waits for an answer hears that none will come, so everything is put away below.
    browser.on("exit", driver.ended);
    const { open } = driver;
    if (downloads) await driver.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    // A few at a time, so a small computer keeps memory to spare.
    const results = [];
    const queue = jobs.map((job, i) => [job, i]);
    await Promise.all(Array.from({ length: Math.min(atOnce, jobs.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const page = await open(next[0].url ?? url);
        results[next[1]] = await next[0](page);
        await page.close();
      }
    }));
    return results;
  } finally {
    clearTimeout(timer);
    process.off("exit", stop);
    if (socket?.readyState === 1) socket.send(JSON.stringify({ id: 1e9, method: "Browser.close" }));
    await Promise.race([new Promise((ok) => browser.exitCode === null ? browser.once("exit", ok) : ok()), wait(4000).then(() => browser.kill("SIGTERM"))]);
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

export const withPage = async (url, options, job) => (await withPages(url, options, [job]))[0];
