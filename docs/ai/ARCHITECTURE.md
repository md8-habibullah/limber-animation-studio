# Limber: architecture

Limber is a character animation studio that runs locally in the browser. How to set it up, check a change and keep the documents current is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Ground rules

- All code here is original. It is written from public documentation and observed behavior of similar tools. No code, name, logo or styling is taken from another product.
- Nothing the user makes leaves the computer. There is no server, account, analytics or call to another server at run time. Open every file a person brings in through `openModel` or `readModel` in `core/import.ts`. They give a model only the files that came with it, and never an address it names (`core/pictures.ts`).
- Bundled animations, rig and props must be CC0. Record the maker and source of each one in `public/library/CREDITS.md`.

## The one data type

Every tool reads and writes a `Motion`: a fixed frame rate, a frame count, one rotation per bone per frame, and a position per frame for the bones that travel. A tool never edits another tool's state. It takes a `Motion` and returns a new one, so results can be chained, undone, exported and tested without a browser.

Hand edits are sparse keys kept in layers above a `Motion`. Flattening the layers gives a `Motion` again.

A loop ends on a copy of its first frame, so a player never shows that frame twice. Library walks carry real travel; `inPlace` takes it out.

## Folders

| Folder | Holds |
|---|---|
| `src/core` | Motion, skeleton, layers, IK, retargeting, blending, import, export (FBX, GLB, WebM, PDF), project files, storage. No page code. |
| `src/labs` | One file per tool. Depends on `core` only. |
| `src/ui` | Panels, timeline, viewport and controls. `studio.ts` holds the state; panels listen to it and never to each other. |
| `public/library` | Bundled CC0 characters and animations. Built by `npm run library`. |
| `tests` | Vitest tests for `core` and `labs`. |
| `tools` | The library builder, the walkthrough that uses the app in a real browser, and the camera for the manual. |
| `docs/manual` | The manual. Its pictures are taken by `npm run manual`. |
| `docs/images` | Pictures for the README, taken by the walkthrough. |
| `.github` | Issue forms, and the checks GitHub runs on Linux and Windows. |

## Features

All of these are built.

| Tab | What it does | Code |
|---|---|---|
| Pose | Joints by hand or IK, copy, mirror, layers | `core/ik`, `core/layers`, `core/mirror` |
| Shape | Timing, exaggeration, manner, walking in eight directions | `labs/shape` |
| Weight | Heaviness, follow-through, smoothing, feet that stay put | `labs/physics` |
| Join | Several animations played as one | `core/blend` |
| Fall | A physical fall from a push, then getting up | `labs/ragdoll` |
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
3. `core/match.ts` says which bone is which part of a body: by known names, then by the shape of the skeleton. If parts are missing, `readModel` throws `NeedsSkeleton`, which carries the opened model.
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

The places a person can drag are `MARKS` in `labs/joints`. All other joints follow from them, unless they were moved on their own (`Moved`).

## Things that are easy to get wrong

- An animal's bones use a person's part names (front legs are arms), so posing, IK, layers and export work on it unchanged. `Humanoid.fourLegged` tells them apart.
- `retarget` lines limbs up by where they point. Collarbones, necks and feet are left out on purpose: skeletons put those joints in very different places.
- A hand without separate fingers gets one chain, `middle_01` to `middle_03`, and closes as a mitten.
- A limit in the fitting or binding code is a measured one. Before changing it, compare the found joints with the true ones on several rigged models, as `tests/autorig.test.ts` does.
- Names a file gives its bones are kept for export. `Humanoid` turns them into parts. Never look for a bone by its name outside `core/match.ts`.
- `DRACOLoader` and `KTX2Loader` fetch helpers that lie beside them. In development they must stay out of Vite's bundling (`optimizeDeps.exclude`), and `core/pictures.ts` lets only the app's own copy through.
- A picture of a character is taken before it goes on the stage (`ui/portrait.ts`). Taking it later removes the model from the stage for a moment.
- Sprites are framed by the skin itself, measured on every frame and direction, held props included.
- IndexedDB is `limber`, version 3. Add a table by raising the version in `core/store.ts`. Rows from older versions stay as they were, so every new field is optional: characters from 0.1 have no `path` and no picture, and their marks have no depth (`withOldMarks`).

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

Checked against npm on 2026-12-27 and pinned exactly in `package.json`: three 0.188.0, @dimforge/rapier3d-compat 0.21.0, @comfyorg/fbx-exporter-three 1.0.2, fflate 0.8.4, vite 8.4.6, vitest 5.1.2, typescript 7.1.2, @types/three 0.188.0, @types/node 26.6.12, @fontsource/barlow 6.0.1, @fontsource/comic-neue 6.0.0, @fontsource/bangers 6.0.1. Their licences are in `public/licenses.txt`; update it when one changes.

## Commands

- `npm run dev` starts the app on http://127.0.0.1:5190
- `npm run check` checks types
- `npm test` runs the tests
- `npm run look -- <folder>` walks through the running app in a hidden browser, checks it and saves pictures. Add part of a name to run less, such as `story|comic`. Set `LIMBER_BROWSER` to the program of a Chrome, Edge or Brave. Without it, `~/.local/bin/brave-tool` is used.
- `npm run manual` takes the pictures of the manual from the running app. Add part of a name to take fewer.
- `npm run build` makes the files to host, in `dist`. Any plain file server will do, at the top of a site or in a folder. `.github/workflows/pages.yml` puts them on GitHub Pages.
- `npm run library` rebuilds the animation library from the downloaded packs
