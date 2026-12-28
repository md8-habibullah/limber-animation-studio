<h1 align="center">Limber: free 3D character animation, in your browser</h1>

<p align="center">Pose, rig and animate 3D characters. Turn a video into an animation. Let your AI app do the work.<br>No account, nothing locked, and nothing you make leaves your computer unless you send it.</p>

<p align="center">
  <a href="https://md8-habibullah.github.io/limber-animation-studio/"><b>Open it in your browser</b></a> &nbsp;|&nbsp;
  <a href="https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-Setup.exe"><b>Windows</b></a>, <a href="#on-a-mac"><b>Mac</b></a>, <a href="#on-linux"><b>Linux</b></a> &nbsp;|&nbsp;
  <a href="https://md8-habibullah.github.io/limber-animation-studio/about/"><b>Watch the film</b></a> &nbsp;|&nbsp;
  <a href="docs/manual/README.md"><b>Manual</b></a>
</p>

<p align="center"><a href="https://md8-habibullah.github.io/limber-animation-studio/"><img src="docs/media/hero.webp" width="960" alt="A 3D character moves on the stage of Limber, with the timeline below"></a></p>

<p align="center">
  <a href="https://github.com/md8-habibullah/limber-animation-studio/actions/workflows/check.yml"><img src="https://github.com/md8-habibullah/limber-animation-studio/actions/workflows/check.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/md8-habibullah/limber-animation-studio/actions/workflows/engines.yml"><img src="https://github.com/md8-habibullah/limber-animation-studio/actions/workflows/engines.yml/badge.svg" alt="Exports opened in Blender and Godot"></a>
</p>

| Pose by hand | Animate from a video | Animals too |
|---|---|---|
| ![A joint is dragged and the arm follows](docs/media/pose.webp) | ![The movement of a person in a film goes to a character](docs/media/video.webp) | ![An animal on four legs walks](docs/media/animals.webp) |
| Drag a hand and the arm follows. Copy, flip and layer your poses. | Read the movement of up to four people from a film, on your own computer. | Horses, dogs, deer and more, with their own skeleton or a new one. |

- **Your characters.** Drop in a model from Mixamo, Blender, VRoid or a ZIP. No skeleton? Limber makes one.
- **85 animations** and three characters to start from, free for commercial work.
- **Your programs.** Export to Blender, Godot, Unity, Unreal, Maya, the web or a video.
- **Your AI app.** Claude, ChatGPT, Cursor, Gemini and others can work in it while you watch.

<p align="center"><a href="https://md8-habibullah.github.io/limber-animation-studio/about/"><img src="docs/media/poster.webp" width="720" alt="Watch the film about Limber, with sound"></a></p>

## Get started

### On Windows

![Download, open, and choose More info, then Run anyway](docs/media/windows.webp)

1. Download [Limber-Setup.exe](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-Setup.exe) and open it.
2. Windows may warn about an unknown publisher, because the installer is not signed. Choose **More info**, then **Run anyway**.
3. Limber starts. Nothing else has to be installed, and it works without internet.

### On a Mac

You need macOS 13 (Ventura) or newer. **About This Mac**, in the Apple menu, says which chip yours has.

1. Download Limber for a Mac with an [Apple chip (M1 or newer)](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-apple-silicon.dmg) or an [Intel chip](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-intel.dmg).
2. Open the file and drag Limber to Applications. Then open Limber there.
3. The first time, macOS says it cannot check Limber, because the app is not registered with Apple. Close that message, open **System Settings**, **Privacy & Security**, scroll down and press **Open Anyway**.

### On Linux

- **Ubuntu, Debian, Mint:** download the [.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.deb), then open it, or run `sudo apt install ./Limber-linux-x64.deb` in its folder.
- **Fedora, Arch, openSUSE and others:** download the [AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.AppImage), allow it to run (`chmod +x Limber-linux-x64.AppImage`, or in the file's properties), and open it. Nothing is installed.
- **ARM computers:** [.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.deb) and [AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.AppImage).

### In a browser

Open [the live version](https://md8-habibullah.github.io/limber-animation-studio/) in a current Chrome, Edge or Brave. There is nothing to install.

### From the source, on Windows, macOS or Linux

![The four commands that start Limber from its source](docs/media/run.webp)

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.12 or newer.

```bash
git clone https://github.com/md8-habibullah/limber-animation-studio.git
cd limber-animation-studio
npm install
npm run dev
```

Then open http://127.0.0.1:5190. Only `npm install` needs the internet. To update, run `git pull` and then `npm install`. Your saved work is in the browser, not in this folder.

**New here?** Limber welcomes you with four ways to begin, such as a look around or your first animation, and you can skip all of it. **How to** on each panel shows where to click. The [manual](docs/manual/README.md) explains everything with pictures, beginning with [your first animation in ten steps](docs/manual/first-animation.md).

## What each tool does

| Tool | Use it to |
|---|---|
| Pose | Turn or drag joints by hand, choose hand shapes, copy and flip poses, and stack edits in layers |
| Face | Give expressions, let it blink, lead the eyes, and move the lips with a sound |
| Video | Read the movement of a person from a film, with hands and face |
| Between | Make poses between two keys, shift the timing, and turn an animation into a few keys |
| Shape | Change the timing of all or a part, hold a pose, change the manner, exaggerate, or make a walk go in eight directions |
| Weight | Make a move heavier or lighter, and stop feet from sliding |
| Join | Play several animations as one |
| Fall | Push the character over, choose how it lands, and have it get up again |
| Hold | Put a sword, a gun or your own prop in its hands, and look from its eyes |
| Direct | Steer the character live and record takes |
| Surface | Change colors, pictures and shine of the character |
| Sprites | Turn an animation into a sprite sheet for a 2D game |
| Animals | Bring in a horse, deer, dog, cat or bear, with seven gaits |
| Story | Place a cast, set up camera shots and build a storyboard |
| Comic | Lay out pages with panels and balloons, and save them as PDF |

There are 85 animations to start from, and three characters, one of them with a face.

| | |
|---|---|
| ![A scene with two characters and a tree, with the camera settings beside it](docs/images/story.png) | ![A character holding a sword with both hands](docs/images/weapons.png) |
| ![A face that speaks, with expressions and sliders beside it](docs/images/face.png) | ![A jog turned into a sprite sheet](docs/images/sprites.png) |

## Bring in your own character

Open the **Characters** tab, or drop files, a folder or a ZIP anywhere on the window.

- **Rigged character** is for a model that has a skeleton, such as one from Mixamo, Unreal, Unity or VRoid. It keeps its skeleton, and every animation works on it. Animals on four legs keep theirs too, with the animations in their file.
- **Unrigged model** is for a plain shape. Limber finds its joints, you check them, and it gets a skeleton with fingers. A dog, a horse or another animal on four legs gets one too, with a walk, a trot and a gallop.

![A statue that was given a skeleton walks with its stick](docs/manual/images/unrigged-walk.webp)

It reads GLB, glTF, FBX, OBJ, DAE, VRM and USDZ models, and FBX, GLB, BVH and VRMA animations. The [manual](docs/manual/README.md) shows each step with pictures: [with a skeleton](docs/manual/rigged-character.md), [without one](docs/manual/unrigged-model.md), and [files, folders and ZIPs](docs/manual/files.md).

## Let your AI app work in it

Write to your AI app in your own words, and it does the work in Limber:

> I have a knight in heroes.zip. Put a walk on him, make him look exhausted, and export it for Unreal.

It brings in the character, changes the animation, looks at pictures of the result, corrects it and writes the file. Watch it in the open app, stop it or undo it, or let it work while Limber is closed.

![An AI app at work in Limber, with the bar that stops it](docs/media/ai.webp)

- **Claude desktop app:** download `limber.mcpb` from the [newest release](https://github.com/md8-habibullah/limber-animation-studio/releases/latest) and add it in Claude's settings, under Extensions.
- **Claude Code, ChatGPT, Codex, Cursor, Antigravity, Gemini CLI and others that know MCP:** download `limber-ai.zip`, and follow [the steps for your app](docs/manual/ai.md).

It reads and writes only in folders you allow, never replaces a file unless you allow it, and can't delete your work without your click. Your AI app sends what it asks for, such as pictures of your character, to the company behind it. [Privacy](PRIVACY.md) has the details.

## Save your work

- **Save** keeps an animation in this browser, under My animations. Clearing the browser's data removes it.
- **Project** saves everything to one file. Use it for backups or to move to another computer.
- **Export** asks where the file is going: Unity, Unreal, Godot, Blender, Maya, the web, a VRM avatar or a video. The kind of file, size, direction and joint names then fit that program, and a small script can set it up there. It writes FBX, GLB, BVH, VRMA, MP4, WebM and PNG.

## Useful keys

| Key | Does |
|---|---|
| Ctrl+K | Search all commands |
| Space | Play or pause |
| Left, Right | One frame back or forward, or ten with Shift |
| E, W | Turn joints, or move hands and feet |
| K, Delete | Add or remove a key |
| 1, 2, 3, F | Look from the front, the side or above, or at the whole body |
| Ctrl+I, Ctrl+E | Import, export |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |

Press **?** in Limber for all of them, or see [the page with every key and mouse move](docs/manual/keys.md).

## If something goes wrong

| You see | Do this |
|---|---|
| PowerShell says running scripts is disabled | Use Command Prompt (`cmd`) instead |
| `npm` is not recognized | Install Node.js, then open a new terminal |
| Port 5190 is already in use | Limber is already running in another terminal. Use that one, or close it first. |
| "Limber could not start", with a mention of 3D graphics | In a browser: turn on hardware acceleration in its settings, then restart it. In the Limber app: install the newest driver of the graphics card, then restart the computer. A virtual or remote computer may have no 3D graphics at all |
| An error about a missing `win32` or `linux` package | Delete the `node_modules` folder and run `npm install` again. That folder cannot be copied between systems. |
| Your saved animations are gone | Use the same browser and the same address as before. `localhost:5190` and `127.0.0.1:5190` keep separate work. |

More is in [the manual](docs/manual/trouble.md). For anything else, [open an issue](https://github.com/md8-habibullah/limber-animation-studio/issues/new/choose).

## Known limits

- It has been used in Brave on Linux. Chrome and Edge are built on the same engine. Firefox and Safari have not been tried.
- Exported files are read back and compared, and opened in Blender and Godot by [automatic checks](docs/ENGINE-CHECKS.md). Unity, Unreal and Maya still need people to look. Reports are welcome.
- Making a skeleton works for bodies with two arms and two legs, and for animals on four legs. It is least sure of figures with a very large head, a cape, or arms pressed to the body.
- An AI can misjudge a movement. Look at the result before you use it. Working with an AI has been tried with Claude Code. The other AI apps use the same standard and were set up from their own documentation.
- Blender's own `.blend` files open in the installed app when Blender is on the same computer. In a browser, export a GLB from Blender instead.

## Host it

Run `npm run build` and put the contents of the `dist` folder on any web host, at the top of a site or in a folder. It must be served over HTTPS. Each visitor's work stays in their own browser.

On GitHub Pages, `.github/workflows/pages.yml` does this after every change to `main`. In the repository's settings, under Pages, the source must be **GitHub Actions**. In a copy of this repository, first remove the line in that file that names the owner.

## More

- [The manual](docs/manual/README.md)
- [Changes in each version](CHANGELOG.md), and [what comes next](docs/PLAN.md)
- [Working on Limber](CONTRIBUTING.md), and [how it is built](docs/ai/ARCHITECTURE.md)
- [Privacy](PRIVACY.md) and [security](SECURITY.md)
- [How we treat each other](CODE_OF_CONDUCT.md)

If Limber helps you, a star helps other animators find it.

## Licence and credits

Limber's code is free to use under the [MIT licence](LICENSE).

The characters and animations are by [Quaternius](https://quaternius.com), free to use under CC0. See [their credits](public/library/CREDITS.md). Limber is built with [three.js](https://threejs.org) and [Rapier](https://rapier.rs). Videos are read with [MediaPipe](https://ai.google.dev/edge/mediapipe) and its models, under the Apache licence 2.0. The licences of all bundled software and fonts are in [public/licenses.txt](public/licenses.txt) and [bridge/licenses.txt](bridge/licenses.txt).

Built by [MD. Habibullah Sharif](https://habibullah.dev), in collaboration with Yousuf Abdullah, whose idea it was.
