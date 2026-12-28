# Limber: architecture

Limber is a character animation studio that runs locally in the browser. How to set it up, check a change and keep the documents current is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Ground rules

- All code here is original. It is written from public documentation and observed behavior of similar tools. No code, name, logo or styling is taken from another product.
- Nothing the user makes leaves the computer. There is no account, analytics or call to another server at run time. The one server is the program for AI apps, which the user starts through their AI app and which listens on this computer only. Open every file a person brings in through `openModel` or `readModel` in `core/import.ts`. They give a model only the files that came with it, and never an address it names (`core/pictures.ts`).
- Bundled animations, rig and props must be CC0. Record the maker and source of each one in `public/library/CREDITS.md`.

## The one data type

Every tool reads and writes a `Motion`: a fixed frame rate, a frame count, one rotation per bone per frame, and a position per frame for the bones that travel. A tool never edits another tool's state. It takes a `Motion` and returns a new one, so results can be chained, undone, exported and tested without a browser.

Everything a person or an AI can do is a command in `commands/list.ts`: its name, its settings with their limits, its keys, and whether it only looks, changes the stage, keeps something or deletes. Buttons, keys, the search box (Ctrl+K), the AI tools and the tests all read that one list. `ui/acts.ts` does the work of each command, and `ui/desk.ts` is the only way in: it checks the settings, runs one command at a time and turns each change into one undo step.

Hand edits are sparse keys kept in layers above a `Motion`. Flattening the layers gives a `Motion` again.

A loop ends on a copy of its first frame, so a player never shows that frame twice. Library walks carry real travel; `inPlace` takes it out.

## Folders

| Folder | Holds |
|---|---|
| `src/commands` | The list of commands, the checking of settings, which key does what, and which words mean the same in a search (`words.ts`). No page code. |
| `src/core` | Motion, skeleton, layers, IK, retargeting, blending, import, export (FBX, GLB, WebM, PDF), project files, storage. No page code. |
| `src/labs` | One file per tool. Depends on `core` only. |
| `src/ui` | Panels, timeline, viewport and controls. `studio.ts` holds the state; panels listen to it and never to each other. |
| `bridge` | The program that AI apps start. It runs in Node and uses `src/commands`, `core/bundle` and `core/tables` only. |
| `desktop` | The app for Windows, Mac and Linux: its main program, the small door to the page (`preload.ts`, and `said.ts` with what can be asked), updates, icons. Its two large tools have a `package.json` of their own, so nobody else has to install them. |
| `skills/limber` | The written guide for AI apps, as a skill. `how_to` reads the same files. |
| `public/library` | Bundled CC0 characters and animations. Built by `npm run library`. |
| `tests` | Vitest tests for `core`, `labs`, `commands` and `bridge`. |
| `tools` | The library builder, the walkthrough that uses the app in a real browser, the camera for the manual, the packing of the program for AI apps (`pack.mjs`) and the check that uses the packed program (`ai.mjs`), the building of the Windows app (`desktop.mjs`) and the two checks that use it (`try-desktop.mjs`, and `try-installer.mjs` on GitHub's Windows computers). |
| `docs/manual` | The manual. Its pictures are taken by `npm run manual`. |
| `docs/images` | Pictures for the README, taken by the walkthrough. |
| `.github` | Issue forms, the checks GitHub runs on Linux, Windows and macOS, and the job that adds the files to a release. |

## Features

All of these are built.

| Tab | What it does | Code |
|---|---|---|
| Pose | Joints by hand or IK, hand shapes, copy, mirror, layers | `core/ik`, `core/layers`, `core/mirror`, `labs/weapons`; in words for AI apps `labs/posing` |
| Face | Expressions, 52 shapes, blinking, eyes, lips from a sound | `core/face`, `core/shapes`, `labs/faces`, the sample in `labs/mask` |
| Video | The movement of a person from a film | `ui/seeing` finds the points, `labs/mocap` turns them into movement |
| Between | Poses between keys, timing, making keys | `core/between` |
| Surface | Colors, pictures and shine | `labs/surface` |
| Shape | Timing of all or a part, holding a pose, exaggeration, manner, walking in eight directions | `labs/shape` |
| Weight | Heaviness, follow-through, smoothing, feet that stay put | `labs/physics` |
| Join | Several animations played as one | `core/blend` |
| Fall | A physical fall from a push, landing as asked, then getting up | `labs/ragdoll` |
| Weapons | Held props, a second hand on the grip, first and third person views | `labs/weapons` |
| Direct | Live steering, recorded as takes | `labs/director` |
| Sprites | Frames and directions to a sprite sheet with JSON | `labs/sprites` |
| Animals | Five four-legged animals, seven gaits | `labs/animals` |
| Story | A cast, set pieces, camera shots, drawn styles, a storyboard | `labs/shots`, `labs/ink`, `labs/pieces` |
| Comic | Pages, panels, balloons, PDF | `labs/comic` |
| Characters | Bringing in characters, and giving a skeleton to a model that has none | See the next two parts |

## How a file comes in

1. `core/bundle.ts` turns files, folders and ZIPs (`core/zip.ts`) into a shelf: models, animations, pictures beside them, and what can't be used and why.
2. `core/import.ts` opens one. `openModel` reads any kind of file, finds its pictures and corrects its size. `readModel` also needs a skeleton, and puts it into a resting pose, upright and facing forward. Everything it finds, corrects or misses becomes a note for the report.
3. `core/match.ts` says which bone is which part of a body: by known names, then by the shape of the skeleton. An animal's four legs are found by where they stand (`core/fourlegs.ts`). Before that, `core/loose.ts` hangs loose feet from the legs, with their animations written anew, and gives legs of one bone a knee and a foot. If parts are missing, `readModel` throws `NeedsSkeleton`, which carries the opened model.
4. `ui/importer.ts` asks the person only then: `ui/matcher.ts` pairs bones by hand, and `ui/rigger.ts` makes a new skeleton. A pairing is kept in the table `skeletons` under the names of the bones, so the same skeleton is known next time.

## How a skeleton is made

| Step | Code |
|---|---|
| Things a body carries are found: pieces with no twin on the other side that stick out. Later a hat, if no body is seen clearly. | `labs/carried` |
| Which way is up, and which way it faces | `labs/stand` |
| The body is filled with cells | `labs/solid` |
| A body is fitted to the middle lines of that shape, which gives the joints and how sure they are | `labs/fit`, `labs/joints` |
| Fingers are found by walking along the skin | `labs/hands` |
| The skin is bound by distances through the body, with walls between limbs. Carried things follow the one bone that touches them most. | `labs/bind`, `labs/autorig` |
| It is stretched and walked for checking | `labs/tryout` |
| An animal on four legs goes another way: feet, back, head and tail are measured in the cells, the skin is bound by distances through the body, and it gets the bones of `labs/animals`, so every gait fits. | `labs/beast`, `ui/beast` |

The places a person can drag are `MARKS` in `labs/joints`. All other joints follow from them, unless they were moved on their own (`Moved`).

## How an AI app works in it

```
AI app  <-- MCP -->  bridge/main  -->  bridge/hub  <-- http on 127.0.0.1 -->  ui/bridge in an open page
                                                                         or in a hidden browser (bridge/engine)
```

| Step | Code |
|---|---|
| The AI app starts the program. It offers the commands as tools, plus `list_files`, `how_to`, `open_limber` and `run_command`. | `bridge/main`, `bridge/tools`, `bridge/guide` |
| The first program becomes the hub on a port from 5191 to 5195. Programs of other AI apps pass their work to it, and one takes over when it ends. | `bridge/line`, `bridge/hub` |
| Files are read and written by the program, only in the allowed folders. The page gets bytes, never paths. | `bridge/folders` |
| Work goes to the page that was used last. If none is open, the hub starts the user's own browser, hidden, with a profile of its own, and closes it after 5 minutes without work. | `bridge/engine` |
| The page takes one piece of work at a time and does it through `ui/desk`, as a button does. | `ui/bridge` |
| What is kept (characters, animations, shots, pages) also lies in Limber's own folder, so open pages and the hidden one show the same things. The newer row wins, and deletions are remembered. | `bridge/shelf`, `core/store` |

The messages between hub and page are in `bridge/wire.ts`. Raise `SPEAKS` there when one changes in a way that older pages can't read.

## Help inside the app

- **Hints.** `ui/hints.ts` shows them for the pointer and for the Tab key. The words come from a control's own `title`, which commands fill in with their key, or by its label from the list in `ui/hintwords.ts`. A new control needs one or the other.
- **How to.** `CARDS` in `ui/guide.ts` holds the steps for each panel, tool, tab and view of the timeline. Each step names the control its number lies on. A new tool needs a card.
- **The welcome** is `ui/welcome.ts`. It keeps how far somebody came under `limber.guided` in the browser (`Way`), after every step, so a reload goes on there. Anything damaged begins again, and a browser that blocks its storage keeps it until the page closes. `tools/look-welcome.mjs` tries all of this with clicks, also on a finished build.
- **The glass.** `.guide` and `.welcome` float over the work as soft glass (`--glass` in `style.css`). It darkens what is behind, so the text can be read over the white timeline too.
- **A look around** is `tour` in `ui/guide.ts`: steps with `stop` get a frame and **Next**. A step with `from` needs something that a reload takes away, and goes back to that step.
- **The guide for newcomers** is `firstSteps` in the same file. A step is done when the studio says so, not when a button was pressed.
- **The manual** is opened by F1 on the page in the `data-help` of the panel under the pointer.
- Joints are shown by the names people use (`Humanoid.nameOf`), and written to files by their own.

`tests/guide.test.ts` and the walkthrough (`tools/look-help.mjs`) fail when a tool has no card, a number has nowhere to lie or a control has no hint.

## The desktop app

`desktop/main.ts` shows the same built page in a window, at the address `limber://app`. That address never changes, so storage stays. The page finds `window.limberDesktop` and asks through it; `ui/computer.ts` is the only file that knows the difference between a browser and the app.

- **Writing files.** The page may write only to places a person chose in a save window, or to files they opened. The main program keeps that list, and `preload.ts` never lets the page add to it.
- **AI apps.** The app is also the hub (`bridge/program.ts`), but does not count as an AI app. AI apps start `Limber.exe` as plain Node (`ELECTRON_RUN_AS_NODE`) with `resources/ai/limber.mjs`. While the window is closed, that starts `Limber.exe --hidden-page=…` in place of a browser.
- **Stored work.** `ui/keeper.ts` stores the stage a moment after each change, and `main.ts` puts it back at the start. When the window closes, the page is asked to finish first.
- **Blender.** `bridge/blender.ts` finds Blender and runs `open_blend.py` in it. For rigs with many steering bones, the script builds a new skeleton of the deforming ones and bakes every action onto it.
- **Updates.** `desktop/update.ts` looks at the newest release on GitHub. On Windows it takes the installer, and starts it only if its checksum is the one GitHub gives. Elsewhere it shows the link to the file that fits (`fileFor`).
- **An AppImage** lies in a new place at every start, so nothing may remember a path inside it. AI apps start the file itself with `--for-ai`, and `passOn` in `main.ts` starts `limber.mjs` from inside. `appImage` in `bridge/engine.ts` tells our own file from that of an AI app that is an AppImage too.
- **What people download** is made by `npm run desktop -- installer`, on a computer of each kind. `.github/workflows/apps.yml` makes all of them, installs and uses each one (`tools/try-installer.mjs`, `tools/try-package.mjs`), and is part of the release too, which stays a draft until every one works. GitHub's Intel Macs have no 3D of any kind, not even Chromium's own (electron/electron#53994 found the same). So `try-package` checks installing, the signature, the message and the program for AI apps there, and the job `mac-intel-in-use` of `desktop.yml` uses the same file in full on a Mac with an Apple chip, when somebody starts that workflow by hand. That Mac translates the whole app and is very slow at it, so the job waits longer (`LIMBER_PATIENCE`), keeps a picture of the window, and is no part of the release. On 2026-12-29 all of the studio worked there; only a hidden start took longer than the 90 seconds that one question waits. Since then the hub lets such a start go on and tells the AI app to ask again (`someone` in `bridge/hub.ts`). The app allows drawing by the processor (`enable-unsafe-swiftshader`), and the tests must not add that switch themselves, or they hide its absence. A branch whose name begins with `try/` runs it without touching `main`.
- **Signatures.** None is paid for. A Mac app has the free kind (`identity: "-"`), without which newer Macs call it damaged.

`npm run desktop -- start` builds and starts it. Run `npm run pack` and, once, `npm ci && npx install-electron --no` in `desktop` before.

## Things that are easy to get wrong

- An animal's bones use a person's part names (front legs are arms), so posing, IK, layers and export work on it unchanged. `Humanoid.fourLegged` tells them apart, and `Humanoid.stands()` gives the two or four limbs a body stands on.
- What tells left from right on a person does not hold for an animal: its heels can stand ahead of its paws. Its front legs are always ahead of its hind legs, so those are asked.
- three.js's `AnimationMixer` writes only values that changed since its last step. Don't put a pose back between two steps of one clip.
- `retarget` lines limbs up by where they point. Collarbones, necks and feet are left out on purpose: skeletons put those joints in very different places. Between two animals it also puts all four feet where the first one had them.
- A hand without separate fingers gets one chain, `middle_01` to `middle_03`, and closes as a mitten.
- A limit in the fitting or binding code is a measured one. Before changing it, compare the found joints with the true ones on several rigged models, as `tests/autorig.test.ts` does.
- `@mediapipe/tasks-vision` must stay at 0.10.35 or be read closely before it is raised: from 1.0.0 it sends usage numbers to Google. The walkthrough checks that nothing is asked for outside this computer while a video is read.
- The body model wants a square picture. With another shape it puts people who lean in the wrong place (`square` in `ui/seeing.ts`).
- A video is read in the coordinates of the app: the person's left is +X, up is +Y, toward the camera is +Z. The models count down and away from the camera, so two signs change.
- Ctrl+V waits a moment to see whether files are pasted. Any other key or click before that pastes first (`pasteNow` in `ui/keys.ts`), or a quick hand would paste on the wrong frame.
- An FBX is read as it is written: a reader may ignore scales hidden in a node, a bone or a body's binding. `plain` in `core/export.ts` puts every size into the points, in centimetres. `core/check.ts` opens each written file again and compares bones and body with the stage.
- An FBX also says which way is front, and three.js never looks at it. `axisForward: "-Z"` in the exporter's words is a body that faces +Z. Only another program shows a mistake here, so `tools/engines` opens the files in Blender and Godot.
- A GLB without a body still needs a skin, or Blender and Godot take its bones for empty nodes (`withSkin` in `core/export.ts`).
- A BVH starts at the hips with an offset of zero. Programs disagree on whether a travelling joint's offset counts, and zero is right for all of them.
- Godot tells a loop by its name ending in `-loop`, and Unity and Unreal by a setting. `labs/targets.ts` holds what each program wants, and `engines/` the scripts that go along.
- Half of the library moves the fingers. A hand shape laid over it needs more keys wherever they move, which `poseLayer` in `labs/posing.ts` adds.
- Feet of someone who lies or sits on the floor carry nothing (`LYING` in `labs/physics.ts`), so they are neither held nor counted.
- Rarely used parts load late. A page that is open during an update asks for parts that are gone, and says so (`PART_MISSING`), rather than blaming the file.
- What the hub answers to `hello` proves its key for its own port only (`helloWord`). Without the port, another program could pass the question on and use the answer as its own.
- Names a file gives its bones are kept for export. `Humanoid` turns them into parts. Never look for a bone by its name outside `core/match.ts`.
- `DRACOLoader` and `KTX2Loader` fetch helpers that lie beside them. In development they must stay out of Vite's bundling (`optimizeDeps.exclude`), and `core/pictures.ts` lets only the app's own copy through.
- A picture of a character is taken before it goes on the stage (`ui/portrait.ts`). Taking it later removes the model from the stage for a moment.
- Sprites are framed by the skin itself, measured on every frame and direction, held props included.
- The hidden browser must not be closed before the page has said that everything is stored (`settled`). Otherwise the last change is lost.
- In a hidden browser, `Response.blob()` fails for files over about 10 MB. Read them with `arrayBuffer()`.
- The program's standard output belongs to MCP. Anything else written there breaks the connection, so everything goes to standard error.
- A setting, command or word that is named in `skills/limber` has to exist. `tests/bridge.test.ts` checks this.
- IndexedDB is `limber`, version 6. Add a table by raising the version in `core/store.ts`. Rows from older versions stay as they were, so every new field is optional: characters from 0.1 have no `path` and no picture, and their marks have no depth (`withOldMarks`).

Not built yet: see [the plan](../PLAN.md).

## Look

An animator's desk. The panels are a neutral slate so colors in the view read true. The timeline is a light paper exposure sheet and is the one bold element. Red pencil marks keys and blue pencil marks selection and in-betweens, as on paper.

| Token | Value | Use |
|---|---|---|
| desk | `#3A3F45` | Panels |
| well | `#2C3035` | Inputs, view surround |
| paper | `#E9ECEA` | Timeline sheet |
| ink | `#1E2226` | Text on paper |
| blue pencil | `#7FB8DA` | Selection |
| red pencil | `#E0523F` | Keys, playhead |

Type is Barlow, bundled locally, with tabular figures for numbers. Comic pages are lettered in Comic Neue and Bangers.

## Versions

Checked against npm on 2026-12-28 and pinned exactly in `package.json`: three 0.188.0, @mediapipe/tasks-vision 0.10.35 (not the newest, see above), @dimforge/rapier3d-compat 0.21.0, @comfyorg/fbx-exporter-three 1.0.2, fflate 0.8.4, @modelcontextprotocol/server 2.6.0, @modelcontextprotocol/client 2.6.0 (only for tests and tools), vite 8.4.6, vitest 5.1.2, typescript 7.1.2, @types/three 0.188.0, @types/node 26.6.12, @fontsource/barlow 6.0.1, @fontsource/comic-neue 6.0.0, @fontsource/bangers 6.0.1. Their licences are in `public/licenses.txt`, and those of the program for AI apps in `bridge/licenses.txt`, with the packages that the MCP library carries inside. Update them when one changes. `limber.mcpb` follows version 0.3 of the MCPB manifest.

## Commands

- `npm run dev` starts the app on http://127.0.0.1:5190
- `npm run check` checks types
- `npm test` runs the tests
- `npm run look -- <folder>` walks through the running app in a hidden browser, checks it and saves pictures. Add part of a name to run less, such as `story|comic`. Set `LIMBER_BROWSER` to the program of a Chrome, Edge or Brave. Without it, `~/.local/bin/brave-tool` is used.
- `npm run manual` takes the pictures of the manual from the running app. Add part of a name to take fewer.
- `npm run media` records the clips of the README, the public page and its film again. [MEDIA.md](MEDIA.md) says how to change them.
- `npm run build` makes the files to host, in `dist`. Any plain file server will do, at the top of a site or in a folder. `.github/workflows/pages.yml` puts them on GitHub Pages.
- `npm run pack` builds the app and the program for AI apps, and packs `limber.mcpb`, `limber-ai.zip` and `limber-skill.zip` into `release`.
- `npm run ai` uses the packed program as AI apps do, with a real browser. `LIMBER_LOUD=1` shows what the program says.
- `npm run library` rebuilds the animation library from the downloaded packs
