# When something goes wrong

[Manual](README.md) / When something goes wrong

## Starting

| You see | Do this |
|---|---|
| `npm` is not recognized | Install [Node.js](https://nodejs.org), then open a new terminal |
| PowerShell says running scripts is disabled | Use Command Prompt (`cmd`) instead |
| Port 5190 is already in use | Limber is already running in another terminal. Use that one, or close it first. |
| "Limber could not start", with a mention of 3D graphics | In a browser: turn on hardware acceleration in its settings, then restart it. In the Limber app: install the newest driver of the graphics card, then restart the computer. A virtual or remote computer may have no 3D graphics at all |
| An error about a missing `win32` or `linux` package | Delete the `node_modules` folder and run `npm install` again. That folder can't be copied between systems. |

## Bringing in files

| You see | Do this |
|---|---|
| "It keeps its shape in another file, which is missing" | Bring in the whole folder or the ZIP, not only the one file |
| "It was saved as FBX …, which is too old to read here" | Open it in Blender and save it again as FBX or GLB |
| "… is locked with a password" | Unpack the ZIP yourself, then bring in the folder |
| "… cannot be opened here", with a hint | Follow the hint. It names the program and the kind of file to save. |
| "… has a skeleton, but some parts of a body could not be found in it" | [Pair its bones](rigged-character.md#if-limber-asks-which-bone-is-which) |
| "… has no animation in it" | The file holds only a character. Use an animation from the library, or download one that has a movement. |
| The model is gray | Its pictures are missing. Bring in the whole folder or the ZIP. |
| "Only Blender can read .blend files, and Limber did not find it" | Install [Blender](https://www.blender.org), or save a GLB in it: **File, Export, glTF 2.0** |
| Nothing happens when a file is dropped | Close the open box first, then drop it again |

## Your work

| You see | Do this |
|---|---|
| Your saved animations are gone | Use the same browser and the same address as before. `localhost:5190` and `127.0.0.1:5190` keep separate work. |
| Limber or the computer stopped in the middle of work | Start Limber again. It goes on from a few seconds before. |
| "The browser could not save this. Its storage may be full." | Save a project file, then delete characters you no longer need |
| "Limber could not load a part of itself" | Limber was updated while its page was open. Save a project file, load the page again, and open the project if something is missing. |
| You want a backup | Press **Project**, then **Save project**. Keep the file somewhere else. |

## Working with an AI

See [the end of its page](ai.md#if-it-doesnt-work).

## It is slow

- Plug a laptop in. Many run at a fraction of their speed on battery.
- Turn on hardware acceleration in the browser's settings.
- Close other tabs. A character with a very high number of points needs much memory.

## Still stuck?

[Open an issue](https://github.com/md8-habibullah/limber-animation-studio/issues/new/choose). Say what you did, what you expected and what you saw. A picture of the window helps. Attach a file only if you may share it, because everyone can see it there.
