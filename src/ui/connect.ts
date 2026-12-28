import type { Start } from "../../desktop/said";
import type { Bridge } from "./bridge";
import { desktop, saveFile } from "./computer";
import { h, showBox } from "./dom";
import type { Studio } from "./studio";

/* The AI button, the box behind it with the steps for each AI app, and the bar that shows an AI at work. */

const RELEASES = "https://github.com/md8-habibullah/limber-animation-studio/releases/latest";
const WINDOWS = navigator.userAgent.includes("Windows");

type Step = string | { readonly say: string; readonly copy: string } | Node;
interface App { readonly id: string; readonly name: string; readonly steps: (start: Start) => readonly Step[] }

const quoted = (path: string) => (/[\s&()]/.test(path) ? `"${path}"` : path);
const inJson = ({ command, args, env }: Start, more: readonly string[] = []) => JSON.stringify({ mcpServers: { limber: { command, args: [...args, ...more], ...(Object.keys(env).length && { env }) } } }, null, 2);
/** The words of the start as a terminal takes them, and its settings each after `flag`. */
const inTerminal = ({ command, args }: Start) => [command, ...args].map(quoted).join(" ");
const envs = ({ env }: Start, flag: string) => Object.entries(env).map(([k, v]) => `${flag} ${k}=${quoted(v)} `).join("");
/** What has to be there first. The desktop app has it all inside. */
const FIRST = (): readonly Step[] => (desktop ? [] : [
  h("span", {}, "Install ", h("a", { href: "https://nodejs.org", target: "_blank", rel: "noopener" }, "Node.js"), ", if you do not have it. Take the version marked LTS."),
  h("span", {}, "Download ", h("a", { href: RELEASES, target: "_blank", rel: "noopener" }, "limber-ai.zip"), ", unpack it to a place where it can stay, and write that place in the box above."),
]);
const JSON_STEPS = (file: string) => (start: Start): readonly Step[] => [...FIRST(), { say: `Put this in the file ${file}. If the file has other servers in it, add only the part called "limber".`, copy: inJson(start) }];
/** The extension for Claude: the desktop app makes it itself, and otherwise it is on the project's page. */
const EXTENSION = () => (desktop ? h("span", {}, h("button", { onclick: async (e: Event) => {
  const b = e.currentTarget as HTMLButtonElement;
  const as = await saveFile(await (await fetch("limber.mcpb")).blob(), "limber.mcpb");
  if (as) b.textContent = `Saved ${as}`;
} }, "Save limber.mcpb"), " to a place where you find it again.") : h("span", {}, "Download ", h("a", { href: RELEASES, target: "_blank", rel: "noopener" }, "limber.mcpb"), "."));

const APPS: readonly App[] = [
  { id: "claude", name: "Claude", steps: () => [EXTENSION(), "Open the Claude desktop app and go to Settings, Desktop app, and Manage beside Extensions. In older versions it is Settings, Extensions.", "Press Advanced settings, then Install Extension, and choose limber.mcpb.", "Choose the folders where Limber may read and write files, and switch it on.", "Start a new chat and write: What is open in Limber?"] },
  { id: "claude-code", name: "Claude Code", steps: (start) => [...FIRST(), { say: "Run this in a terminal:", copy: `claude mcp add ${envs(start, "--env")}--scope user limber -- ${inTerminal(start)}` }, "Start Claude Code again and write: What is open in Limber?"] },
  { id: "chatgpt", name: "ChatGPT", steps: (start) => [...FIRST(), { say: `Add this to the file ${WINDOWS ? "%USERPROFILE%\\.codex\\config.toml" : "~/.codex/config.toml"}. The ChatGPT desktop app and Codex both read it.`, copy: `[mcp_servers.limber]\ncommand = ${JSON.stringify(start.command)}\nargs = ${JSON.stringify(start.args)}\nstartup_timeout_sec = 30\ntool_timeout_sec = 600${Object.keys(start.env).length ? `\n\n[mcp_servers.limber.env]\n${Object.entries(start.env).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join("\n")}` : ""}` }, "Start the app again and write: What is open in Limber?"] },
  { id: "cursor", name: "Cursor", steps: JSON_STEPS(WINDOWS ? "%USERPROFILE%\\.cursor\\mcp.json" : "~/.cursor/mcp.json") },
  { id: "gemini", name: "Gemini", steps: (start) => ["Gemini CLI is for company plans and paid API keys. With a personal Google account, use Antigravity instead.", ...FIRST(), { say: "Run this in a terminal:", copy: `gemini mcp add --scope user ${envs(start, "-e")}limber ${inTerminal(start)}` }, "Start Gemini CLI again and write: What is open in Limber?"] },
  { id: "antigravity", name: "Antigravity", steps: (start) => [...FIRST(), Object.keys(start.env).length ? { say: "In Antigravity, open the settings for MCP servers, choose to edit the file, and put this in:", copy: inJson(start) } : { say: "Run this in a terminal:", copy: `agy mcp add limber ${inTerminal(start)}` }, "Start it again and write: What is open in Limber?"] },
  { id: "other", name: "Others and Ollama", steps: (start) => [...FIRST(), { say: "Most apps that know MCP take this in their settings:", copy: inJson(start) }, { say: "A small model that runs on your own computer does better with fewer tools. Add --simple for it:", copy: inJson(start, ["--simple"]) }] },
];

function copyBox(text: string): HTMLElement {
  const button = h("button", { onclick: async () => {
    try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { getSelection()?.selectAllChildren(code); button.textContent = "Press Ctrl+C"; }
    setTimeout(() => { button.textContent = "Copy"; }, 2000);
  } }, "Copy");
  const code = h("pre", { tabIndex: 0 }, text);
  return h("div", { class: "copy" }, code, button);
}

export function aiButton(bridge: Bridge, press: () => void): HTMLButtonElement {
  const word = h("span", {}, "AI");
  const button = h("button", { class: "ai-button", onclick: press }, h("i", { "aria-hidden": "true" }), word);
  const show = () => {
    const { state, apps } = bridge;
    button.dataset.state = state === "on" && !apps.length ? "looking" : state;
    button.title = state === "on" ? (apps.length ? `${listed(apps)} can work here` : "Connected, and no AI app is there") : state === "looking" ? "Waits for your AI app to start" : "Let an AI app work in Limber";
  };
  bridge.listen(show);
  show();
  return button;
}
const listed = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** What an AI does now, over the stage, with the button that stops it. */
export function workBar(bridge: Bridge, studio: Studio): HTMLElement {
  const text = h("span", {});
  const fill = h("i", { "aria-hidden": "true" });
  const stop = h("button", { onclick: () => { bridge.now?.stop(); stop.disabled = true; stop.textContent = "Stopping"; } }, "Stop");
  const work = h("div", { class: "at-work", role: "status", hidden: true }, fill, text, stop);
  const offered = h("div", { class: "at-work offer", role: "status", hidden: true });
  let last: Bridge["now"] = null;
  bridge.listen(() => {
    const { now, offer } = bridge;
    // Quick work comes and goes without the bar flickering.
    if (now !== last) { last = now; stop.disabled = false; stop.textContent = "Stop"; if (now) setTimeout(() => { if (bridge.now === now) work.hidden = false; }, 250); else work.hidden = true; }
    if (now) { text.textContent = `${now.by}: ${now.text || now.title}`; fill.style.width = `${Math.round(now.done * 100)}%`; }
    if (offered.hidden !== !offer) {
      offered.hidden = !offer;
      if (offer) offered.replaceChildren(h("span", {}, `${offer.unseen} made “${offer.what}” while Limber was closed.`), h("button", { class: "primary", onclick: () => void studio.attempt(() => bridge.answerOffer(true)) }, "Open it"), h("button", { onclick: () => void studio.attempt(() => bridge.answerOffer(false)) }, "Not now"));
    }
  });
  return h("div", { class: "work-bars" }, work, offered);
}

let chosen = "claude";
let typed = "";
export function showConnect(bridge: Bridge, studio: Studio): void {
  if (document.querySelector("dialog[open]")) return;
  const state = h("div", { class: "ai-state" });
  const steps = h("ol", { class: "guide-steps" });
  const tabs = h("div", { class: "tabs wrap", role: "tablist", "aria-label": "Your AI app" });
  const place = h("input", { type: "text", placeholder: WINDOWS ? "C:\\Tools\\limber-ai" : "/home/you/limber-ai", value: typed, spellcheck: false, oninput: () => { typed = place.value; showSteps(); } });
  const where = h("label", { class: "pick" }, h("span", {}, "Where you unpacked limber-ai.zip"), place);
  const start = (): Start => desktop?.about.start ?? { command: "node", args: [path()], env: {} };
  const path = () => {
    if (bridge.program) return bridge.program;
    const folder = (typed.trim() || place.placeholder).replace(/^"|"$/g, "").replace(/[\\/]+$/, "");
    return folder.endsWith("limber.mjs") ? folder : `${folder}${folder.includes("\\") ? "\\" : "/"}limber.mjs`;
  };
  const showSteps = () => {
    const app = APPS.find((a) => a.id === chosen)!;
    where.hidden = chosen === "claude" || Boolean(desktop ?? bridge.program);
    tabs.replaceChildren(...APPS.map((a) => h("button", { role: "tab", "aria-selected": String(a === app), onclick: () => { chosen = a.id; showSteps(); } }, a.name)));
    steps.replaceChildren(...app.steps(start()).map((s) => (typeof s === "string" ? h("li", {}, s) : s instanceof Node ? h("li", {}, s) : h("li", {}, s.say, copyBox(s.copy)))));
  };
  const showState = () => {
    const { apps, folders, log } = bridge;
    const on = bridge.state === "on";
    const said = on ? (apps.length ? `Connected. ${listed(apps)} can work here.` : "Connected. Start your AI app, and it can work here.") : bridge.state === "looking" ? "Waiting for your AI app to start. It connects by itself." : "Not connected. Set up your AI app with the steps below, start it, and press Connect.";
    state.replaceChildren(h("p", {}, h("i", { class: "lamp", "data-state": on && apps.length ? "on" : bridge.state === "off" ? "off" : "looking", "aria-hidden": "true" }), said),
      bridge.state === "off" ? h("button", { class: "primary", onclick: (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; void studio.attempt(() => bridge.connect()).finally(() => { b.disabled = false; }); } }, "Connect")
        : h("button", { onclick: () => bridge.disconnect() }, "Disconnect"),
      ...(on && folders.length ? [h("p", { class: "hint" }, `It reads and writes files only in ${listed(folders)}.`, desktop && h("button", { class: "quiet-button", onclick: () => void studio.attempt(async () => { await desktop!.ask("folders", { add: true }); }) }, "Add a folder"))] : []),
      ...(log.length ? [h("details", {}, h("summary", {}, "What it did last"), h("ul", { class: "ai-log" }, ...log.slice(0, 12).map((d) => h("li", { class: d.failed ? "wrong" : "" }, h("span", {}, `${d.by}: ${d.title}${d.failed ? ", did not work" : ""}`), h("small", {}, new Date(d.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))))))] : []));
  };
  const quiet = bridge.listen(() => { showState(); showSteps(); });
  const box: HTMLDialogElement = showBox({ class: "box ai-box", "aria-label": "Work with an AI", onclose: () => quiet() },
    h("h2", {}, "Work with an AI"),
    h("p", { class: "hint" }, "Your AI app can do everything in Limber that you can: bring in characters, pose them, look at the result and export it. You see each change here, and Undo takes it back."),
    state, h("h2", {}, "Set up your AI app"), tabs, where, steps,
    h("p", { class: "hint" }, "What the AI asks for, such as pictures of your character, goes to the company behind it. Files stay on this computer unless your AI app sends them."),
    h("div", { class: "buttons end" }, h("button", { onclick: () => box.close() }, "Done")));
  showState();
  showSteps();
}
