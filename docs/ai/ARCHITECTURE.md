# Limber: architecture

Limber is a character animation studio that runs locally in the browser. How to set it up, check a change and keep the documents current is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Ground rules

- All code here is original. It is written from public documentation and observed behavior of similar tools. No code, name, logo or styling is taken from another product.
- Nothing the user makes leaves the computer. There is no server, account, analytics or call to another server at run time. Load every imported model through `inFileOnly` in `core/import.ts`, which stops it from fetching pictures it names elsewhere.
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
| `tools` | The library builder, and the walkthrough that uses the app in a real browser. |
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
| Import character | Also gives a skeleton to a model that has none | `labs/autorig`, `labs/solid` |

Things that are easy to get wrong:

- An animal's bones use a person's part names (front legs are arms), so posing, IK, layers and export work on it unchanged. `Humanoid.fourLegged` tells them apart.
- `retarget` lines limbs up by where they point. Collarbones, necks and feet are left out on purpose: skeletons put those joints in very different places.
- Auto-rigging fills the body with cells and measures distances through it, so a hand beside a hip is not pulled by the hip. It expects two arms, two legs and arms away from the body. Fingers share one chain, `middle_01` to `middle_03`.
- Sprites are framed by the skin itself, measured on every frame and direction, held props included.
- IndexedDB is `limber`, version 2. Add a table by raising the version in `core/store.ts`.

Not built: sound on the timeline, separate fingers in auto-rigging, auto-rigging for animals, Draco or KTX2 compressed GLB files.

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
- `npm run build` makes the files to host, in `dist`. Any plain file server will do, at the top of a site or in a folder.
- `npm run library` rebuilds the animation library from the downloaded packs
