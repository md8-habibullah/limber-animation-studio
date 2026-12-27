# Limber: a 3D character animation studio in your browser

[![Check](https://github.com/md8-habibullah/limber-animation-studio/actions/workflows/check.yml/badge.svg)](https://github.com/md8-habibullah/limber-animation-studio/actions/workflows/check.yml)

Limber lets you pose, change and export animations for 3D characters. It runs in your browser, on your own computer. There is no account, nothing is locked, and nothing you make is sent anywhere.

![A scene with two characters and a tree, with the camera settings beside it](docs/images/story.png)

| | |
|---|---|
| ![A hand being moved, with its keys on the timeline](docs/images/pose.png) | ![A character holding a sword with both hands](docs/images/weapons.png) |
| ![A trotting deer, with sliders for its gait](docs/images/animals.png) | ![A jog turned into a sprite sheet](docs/images/sprites.png) |

## Start it

You need [Node.js](https://nodejs.org) 22.12 or newer, and a current Chrome, Edge or Brave.

1. Get the files. Either choose **Code**, then **Download ZIP** on this page and unpack it, or run:

   ```bash
   git clone https://github.com/md8-habibullah/limber-animation-studio.git
   ```

2. Open a terminal in the folder and run:

   ```bash
   npm install
   npm run dev
   ```

3. Open http://127.0.0.1:5190.

The steps are the same on Windows, macOS and Linux. Only `npm install` needs the internet. After that, Limber works offline, and `npm run dev` is all you need to start it. Press Ctrl+C in the terminal to stop it.

**To update,** run `git pull` and then `npm install`. If you used the ZIP, download it again. Your saved work is in the browser, not in this folder.

## What each tab does

| Tab | Use it to |
|---|---|
| Pose | Turn or drag joints by hand, copy and flip poses, and stack edits in layers |
| Shape | Change timing and manner, exaggerate, or make a walk go in eight directions |
| Weight | Make a move heavier or lighter, and stop feet from sliding |
| Join | Play several animations as one |
| Fall | Push the character over, let it fall, and have it get up again |
| Weapons | Put a sword, a gun or your own prop in its hands, and look from its eyes |
| Direct | Steer the character live and record takes |
| Sprites | Turn an animation into a sprite sheet for a 2D game |
| Animals | Bring in a horse, deer, dog, cat or bear, with seven gaits |
| Story | Place a cast, set up camera shots and build a storyboard |
| Comic | Lay out pages with panels and balloons, and save them as PDF |

There are 85 animations to start from, and two characters.

## Bring in your own character

Press **Import character** and choose a GLB, FBX or OBJ file. If the model has no skeleton, Limber shows it from the front with dots on its joints. Drag any dot that is off, then press **Give it a skeleton**. This works best when the model stands with its arms away from its body. Its fingers will move together, as in a mitten.

## Save your work

- **Save** keeps an animation in this browser, under My animations. Clearing the browser's data removes it.
- **Project** saves everything to one file. Use it for backups or to move to another computer.
- **Export** makes FBX files for Unreal, Unity, Blender and Maya, GLB files for Godot, Blender and the web, WebM video or PNG pictures.

## Useful keys

| Key | Does |
|---|---|
| Space | Play or pause |
| Left, Right | One frame back or forward, or ten with Shift |
| Home, End | First or last frame |
| E, W | Turn or move the picked joint |
| K, Delete | Add or remove a key |
| Escape | Let go of the joint |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |

## If something goes wrong

| You see | Do this |
|---|---|
| PowerShell says running scripts is disabled | Use Command Prompt (`cmd`) instead |
| `npm` is not recognized | Install Node.js, then open a new terminal |
| Port 5190 is already in use | Limber is already running in another terminal. Use that one, or close it first. |
| "Limber could not start", with a mention of WebGL | Turn on hardware acceleration in the browser's settings, then restart the browser |
| An error about a missing `win32` or `linux` package | Delete the `node_modules` folder and run `npm install` again. That folder cannot be copied between systems. |
| Your saved animations are gone | Use the same browser and the same address as before. `localhost:5190` and `127.0.0.1:5190` keep separate work. |

For anything else, [open an issue](https://github.com/md8-habibullah/limber-animation-studio/issues/new/choose).

## Known limits

- It has been used in Brave on Linux. Chrome and Edge are built on the same engine. Firefox and Safari have not been tried.
- Exported files have been read back and compared, but not yet opened in Unreal, Unity, Blender or Maya. Reports are welcome.
- Making a skeleton works for bodies with two arms and two legs, not for animals.
- GLB files compressed with Draco or KTX2 cannot be imported.
- There is no sound on the timeline.

## Host it

Run `npm run build` and put the contents of the `dist` folder on any web host, at the top of a site or in a folder. It must be served over HTTPS. Each visitor's work stays in their own browser.

## More

- [Changes in each version](CHANGELOG.md)
- [Working on Limber](CONTRIBUTING.md), and [how it is built](docs/ai/ARCHITECTURE.md)
- [Privacy](PRIVACY.md) and [security](SECURITY.md)
- [How we treat each other](CODE_OF_CONDUCT.md)

## Licence and credits

Limber's code is free to use under the [MIT licence](LICENSE).

The characters and animations are by [Quaternius](https://quaternius.com), free to use under CC0. See [their credits](public/library/CREDITS.md). Limber is built with [three.js](https://threejs.org) and [Rapier](https://rapier.rs), and the licences of all bundled software and fonts are in [public/licenses.txt](public/licenses.txt).

Made by [MD. Habibullah Sharif](https://github.com/md8-habibullah).
