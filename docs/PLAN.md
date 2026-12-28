# The plan for Limber

What gets built after version 0.1.0, in what order, and how we know each part is finished. Agreed points are under "Decided". Points that need an answer are under "Still open".

**Where we are:** all stages are built, except the level "Better" of stage 6. Stages 0 and 1 came with version 0.2.0, stage 2 with 0.3.0, and stages 3 to 8 with 0.4.0. Version 0.4.1 adds animals that bring their own skeleton, 0.4.2 repairs the way the Windows app is published, 0.4.3 adds help for newcomers inside the app, 1.0.0 is the same app as the first full release, 1.1.1 adds the app for Mac and Linux, and 1.1.2 helps slow computers.

## Decided

| Question | Answer |
|---|---|
| Name | Limber |
| Who it is for | A person who makes 3D animations of any kind and works on Windows. Beginners must be able to use it, and experts must not be slowed down. |
| Screen | The way of working people know from other animation tools: workspaces on top, joints on the left, tools on the right, a deep timeline below. Colors, icons, wording and name stay our own. |
| AI control | Through MCP, in two ways: live in the open app, and on files when the app is closed. |
| AI apps | Claude Desktop, Claude Code, the ChatGPT desktop app, Cursor, Gemini and Antigravity (`agy`), and local models through Ollama. |
| Where animations go | Unity, Unreal Engine, Godot, the web, Blender and Maya. |
| Money | Results may be used in sold work. Every model, animation and library we use must allow that. |
| How it starts | An app for Windows, and since 1.1.1 for Mac and Linux too. The browser version stays, for everything else and for hosting. |
| Game controller | None. |
| Order | AI control, import and export come first. |
| Heavy testing | On GitHub's computers, not on ours. See "Where the heavy testing runs". |

## One idea that holds it together

Today a button calls its tool directly. From stage 2, everything the app can do is a **command** in one list. Each command has a name, a plain description, its settings and one undo step.

Four things read that list: the buttons, the keyboard shortcuts, the AI tools and the help. So a new tool gets a shortcut, AI control and a help entry as soon as it exists, and none of them can fall behind.

## Stages

Each stage ends with something usable, its pages in the manual, its tests, and a note in the change list.

### Stage 0: repair (built)

- One test needs the program `ffmpeg`, so GitHub's checks fail on Linux and Windows. Install it for the Linux check, and skip that one test where it is missing, saying so.

**Done when** the checks are green on both.

### Stage 1: bringing in characters (built)

**Two clear doors for characters**

| Door | For | What happens |
|---|---|---|
| **Rigged character**, keeps its skeleton | A model that already has joints | Its joints are matched to ours. Known skeletons match by themselves: Mixamo, Unreal 4 and 5, Unity, Reallusion, VRM, Blender's Rigify. For any other, a side-by-side screen lets you pair the joints, and the pairing is remembered. |
| **Unrigged model**, rigged here | A model without joints | Dots are placed on the joints for you, and you drag any that are wrong. The skeleton is built, you check it from the front, side and back, and then it is worn. |

If a file goes through the wrong door, the app says so and offers the right one. Each character shows its state: ready, or needs rigging. A character can be rigged again later.

**Smart rigging.** The app does as much as it can by itself, and asks only where it is unsure:

1. Stands the model upright, turns it to face you, and works out its real size.
2. Repairs what gets in the way: loose pieces, holes, doubled points, and parts that touch, such as a hand against a hip.
3. Finds the joints in several ways, compares the answers, and uses left and right to correct each other.
4. Tests its own work: it bends the character into hard poses, looks for torn or crushed skin, and tries again where it finds some.
5. Shows how sure it is of each joint. Sure ones are done. Unsure ones are marked for you to check.

**By hand, when needed:** separate fingers (five, four, three, mitten, none), joints moved by hand in each view, mirrored changes, parts such as swords and pouches fixed to one joint, and a test pose to check the result.

**What can be brought in**

| Kind | Files |
|---|---|
| Characters and props | GLB, glTF, FBX, OBJ, DAE, VRM, USDZ |
| Animations | FBX, GLB, BVH, VRMA |
| Pictures for the surface | PNG, JPG, TGA, DDS, KTX2 |
| Packed together | A ZIP or a whole folder with any of the above |
| Others | Compressed GLB (Draco, Meshopt) |

- Drop anything anywhere on the window. Many files at once are fine.
- A ZIP is opened, sorted into characters, animations and pictures, and shown as a list to confirm.
- After every import a short report says what was found, what was matched, what is missing and what was corrected, such as size, direction or missing pictures.
- A broken or hostile file never breaks the app. ZIPs have size limits and can't write outside their own folder.

**Done when** a set of real files from each source loads, and each damaged file in the test set gives a clear message.

**What is left for later:**

- `.blend` files need Blender on the same computer, which a browser can't start. They move to stage 4. Until then the app says how to save a GLB from Blender.
- Figures with a very large head, a cape, or arms pressed to the body are found less well. The app marks the joints it is unsure of, and they are put right by hand.
- Choosing the number of fingers by hand. Now they are counted by looking, and a hand where none are found closes as a mitten.

### Stage 2: AI control (built)

It begins with the list of commands described above, because the AI tools read it.

**How it connects**

```
AI app  <->  Limber's MCP program  <->  the open app      (live: you see it and can undo it)
                                   <->  its own engine    (app closed: files in, files out)
```

- It works over standard input and output, which every chosen AI app supports, and over a local address for those that prefer it. It serves the 2026-07-28 version of MCP and older ones.
- Claude Desktop gets a one-click `.mcpb` file. A "Connect an AI" screen in the app shows the exact steps for each other AI app, with a copy button.
- Ollama can't use MCP by itself. The manual shows how to connect it through a small client app. A setting offers fewer, simpler tools for small local models.

**What the AI can do**, in about 20 tools rather than hundreds, because an AI picks better from a short list:

| Group | Tools |
|---|---|
| Know | What is open now, search the library, how to do a task |
| Bring in | Import files, match joints, rig a model |
| See | Take pictures from any side and frame; measure sliding feet, jumps in the motion, height and speed |
| Change | Pose, edit keys, reshape, add weight, join, fall, hold a prop |
| Make | Sprite sheets, storyboards, comics, face and video capture once they exist |
| Give out | Export with a check, undo, and any other command by name |

**The skill.** A written guide for the AI: how to work step by step, how to look at its own result, settings for each game engine, and what makes a movement look right. It ships as a skill for Claude, through MCP for apps that support that, and as a tool for all others.

**Safety**

- Every AI change is one undo step, marked as made by the AI. A Stop button is always in sight.
- The AI reads and writes only in folders you have allowed, and never writes over a file unless you allow it.
- Deleting characters or saved work needs your click.
- Only programs on this computer can connect, with a key made for this installation.
- Text inside imported files is treated as content, never as an instruction.
- The privacy page will say plainly that an AI app may send what it asks for, such as pictures and names, to the company behind it.

**Done when** a fixed set of 15 real tasks works, such as "put this walk on my character, make it tired, and export it for Unreal". They are run with Claude Code here, and by hand in the other AI apps.

**What is left for later:**

- Trying the 15 tasks by hand in Claude Desktop, ChatGPT, Cursor, Gemini, Antigravity and a local model. Here they ran with Claude Code only. The other apps were set up from their own documentation.
- The first run on Windows and macOS happens on GitHub's computers, with the check that comes with this version.
- Face and video capture get their tools in stages 6 and 7, when they exist.

### Stage 3: export that fits first time (built)

- One choice, "Where is it going?", sets format, size, direction and joint names: Unity, Unreal 5, Unreal 4, Godot, Blender, Maya, web.
- FBX, GLB, BVH, VRMA, MP4 and WebM video, PNG pictures and sprite sheets.
- With or without the character, in place or traveling, a part of the animation, one file per animation in a ZIP, or a whole set in one file. File names follow a pattern you set.
- Every file is opened again and compared with the original before it is handed over.
- Small helpers for Unity, Unreal and Godot that set up the files on arrival. They are written as plain scripts, so they don't need rebuilding for each engine version.

**Done when** exports are checked automatically in Blender and Godot, in Unity and Unreal too if the trial on GitHub works, and by a written checklist everywhere else.

**What came out of building it**

- Blender showed at once that every FBX file faced backward there, also those of 0.2.0 and 0.3.0. No check in the browser could have seen it.
- Joint names are changed only for characters whose skeleton was made in Limber. Imported ones keep theirs.
- Loops need no script in Godot, which goes by the name. The script there joins many files into one library instead.
- Unity, Unreal and Maya stay on [the written list](ENGINE-CHECKS.md). An automatic check needs somebody's account and licence, and nobody's should be put on GitHub without asking.


### Stage 4: the Windows app (built)

- An installer and an icon. Nothing else to install, and it works without internet.
- Its own Open and Save windows, project files that open with a double-click, saving by itself, and recovery after a crash.
- It contains the MCP program, so AI control needs no other software.
- Blender files (`.blend`) open directly when Blender is installed on that computer.
- Windows will show an "unknown publisher" warning until the installer is signed. Signing costs money, so it is a choice for later.

**Done when** it installs, runs, updates and uninstalls cleanly on a Windows computer without developer tools.

**What came out of building it**

- It is made with Electron, so it draws and makes videos the same on every computer. The page inside is the same as in the browser.
- The first real installation happens on one of GitHub's Windows computers, with `tools/try-installer.mjs`. Here, the app itself was tried on Linux, from its files.
- Saving by itself is in the browser version too.
- It looks for a newer version only when asked. A program that goes to the internet by itself would break the promise on the privacy page.
- Rigs for animators need more than an export from Blender: their real skeleton is taken apart and hidden among control bones. Limber puts it together again.

### Stage 5: the full workspace (built)

- **Workspaces:** Setup, Animate, Browse, Scene, and your own. Panels can be moved, resized, hidden and reset.
- **Joints:** a tree of all joints, a clickable body picture, saved groups, and a mask to change only part of a body.
- **View:** move, turn and size handles, turning points, snapping, four views at once, silhouette, drawn styles, ghosts of nearby frames, motion trails, and a camera that follows.
- **Timeline:** three views of the same animation: strips to arrange clips, curves for exact motion, and keys for timing.
- **In-between tools:** breakdown, blend to neighbor, ease, push and pull, time shift, bake on every second or third frame, clean, reduce, smooth, and matching the ends of a loop.
- **Sound** on the timeline, and a **video to copy from** beside the character.
- **Library:** moving previews, tags, favorites, saved poses for body and hands, and a backup of everything.
- **Surface editor** for colors and pictures on a model.
- A **Simple** setting hides the expert tools. It is on for new users.

**Done when** a walk can be made from nothing with the mouse, and again with the keyboard only. The walkthrough does both (`tools/look-workspace.mjs`).

Decided while building:

- Joints can be turned and moved, not made larger. A joint with another size breaks in most engines.
- A key for a joint counts from there on for the whole layer, as in other programs. Pasted and kept poses are an exception: they leave the poses on other frames as they are.
- Home and End go to the first and last frame. Ctrl+Home and Ctrl+End limit what is played.

### Stage 6: animation from a video (Standard is built)

You choose a video of a person, and the character does the same movement.

1. Choose the video, trim it and pick the person.
2. The movement of body and hands is read, frame by frame.
3. It is fitted to the character, smoothed, and the feet are held to the ground.
4. The video plays beside the result. Frames the app is unsure of are marked in red, so you know where to correct.
5. From there it is a normal animation: every tool works on it.

| Level | What it needs | Licence |
|---|---|---|
| Standard | Any computer. About 21 MB of models. | Apache 2.0, confirmed in the five model cards, the face part included |
| Better, if the trial succeeds | A good graphics card. A separate download of about 150 MB. | Meta's SAM License, which allows sold work with some conditions |

**This stage starts with a trial.** Animations we already have are filmed inside the app and read back, so the error can be measured. If "Better" isn't clearly better, it is left out.

**The trial.** A punch and a walk from the library were filmed from the front and read back. Joints were 10 to 20 cm off on average, measured from the hips, and hands up to 27 cm. Nearly all of that is the reader's own error in depth. What Limber does with the points adds next to nothing: with perfect points the error stays under 5 cm. "Better" has not been tried yet.

Decided while building:

- `@mediapipe/tasks-vision` stays at 0.10.35. Versions from 1.0.0 send usage numbers to Google, which would break the promise on the privacy page.
- Hands and face are looked at in a part of the picture that is cut out around them, so that they are seen as large as possible.
- One part of a video can be 60 seconds long at most, so the memory of a small computer is enough.

A free film of a woman doing jumping jacks was read as well: arms, legs and rhythm are the same, checked by eye on six frames, and her face was found. **Not tried yet:** people who cross each other, turning around, and quick movement on the floor.

**What to expect:** good results from one person, fully visible, with a camera that doesn't move. Turning around, crossed limbs, loose clothes and floor work will need correcting by hand. It copies the movement of people, not of animals.

### Stage 7: faces (built)

- Import and export of face shapes, which many characters already have.
- Sliders for 52 standard face shapes, ready expressions such as happy, angry and surprised, blinking, and eyes that follow a point.
- Face movement read from the same video as the body.
- Lip movement from a sound file.
- A character without face shapes can't show a face animation. The app says so, and still turns the head and moves the jaw and eyes if there are joints for them.
- The sample is the mannequin with a face made in Limber itself (`labs/mask.ts`), with all 52 shapes.
- Lips follow loudness and tone of a sound. They do not know the words.

### Stage 8: the rest (animals and several people are built)

- Rigging for four-legged animals. Built, and measured on the five animals of the app without their skeletons: joints are 1 to 4% of the leg height off on average. The skin moves softly on all five, also between the thick legs of the bear. On 79 free models made by others, 78 were stood up the right way round. The one that was not, a galloping wolf, is reported as unsure, so the person is asked to look.
- Four-legged animals that bring a skeleton. Built, and tried on 24 free files with up to 17 animations each. 21 are understood. The other three have no bones in their legs, and need a new skeleton.
- Several people from one video. Built: up to four, each as an animation of its own.
- Hosting the browser version somewhere other than GitHub Pages, if it is wanted. GitHub Pages is prepared in `.github/workflows/pages.yml`.

## Keyboard and mouse

Two key styles, chosen in Preferences: **Standard** (as in Unity, Unreal and Maya) and **Blender**. Every key can be changed, and a clash is shown at once. **?** shows all keys, and **Ctrl+K** finds any command by typing part of its name. Hints on buttons show their key, and **How to** on each panel shows its steps on the real buttons.

| | Standard | Blender |
|---|---|---|
| Move, turn, size | W, E, R | G, R, S, then X, Y, Z or a number |
| Play or pause | Space | Space |
| Set a key here | K | I |
| One frame back or on; ten | Left, Right; with Shift | the same |
| Previous or next key | Up, Down | the same |
| Copy, paste, paste flipped pose | Ctrl+C, Ctrl+V, Ctrl+Shift+V | the same |
| Back to the resting pose | Alt+W, Alt+E, Alt+R | Alt+G, Alt+R, Alt+S |
| Look at what is picked; at everything | F; Home | Numpad . ; Home |
| Front, side, top view | 1, 2, 3 | Numpad 1, 3, 7 |
| Pick several with a box; the other side | B; Ctrl+Shift+M | the same |
| Undo, redo | Ctrl+Z, Ctrl+Shift+Z | the same |
| Import, export, save, open | Ctrl+I, Ctrl+E, Ctrl+S, Ctrl+O | the same |
| Workspaces 1 to 4 | Shift+1 to Shift+4 | the same |
| Help for what is under the pointer | F1 | the same |

With the mouse: joints light up and show their name under the pointer, the pointer shows what a drag will do, right-click opens a short menu, and panels open with a quick movement that shows where they came from. All movement is switched off for people who set their computer to reduced motion.

## The manual

In `docs/manual`, and inside the app with F1. It also comes as one file to read without internet.

Every page has the same form: what you will make, what you need, numbered steps with a picture for each, how the result should look, and what to do if it doesn't. The most important pages have a short video.

1. Install and start
2. Your first animation in ten steps
3. Finding your way around the screen
4. A character with a skeleton
5. A model without a skeleton
6. Bringing in animations, ZIP files and folders
7. Posing by hand
8. The timeline, curves and keys
9. Reshaping: speed, mood, weight, joining
10. Falls, weapons, sprites, animals, story and comic
11. Animation from a video
12. Faces
13. Using it with an AI: one page for each AI app, with sentences to copy
14. Exporting: one page each for Unity, Unreal, Godot, Blender and Maya
15. All keys
16. When something goes wrong
17. Words explained

Pictures and videos are taken by a script that uses the real app. When a screen changes, they are taken again.

## Quality

| What | Goal |
|---|---|
| Smooth playing | 60 pictures a second with a 50,000-triangle character on a laptop without a graphics card |
| Heavy work | Runs beside the screen, which never freezes. It shows progress and can be stopped. |
| Computer power | Uses the graphics card and all processor cores where they help, and still works without a graphics card |
| Long animations | 10,000 frames can be opened, edited and saved |
| Safety of work | Saves by itself. A crash loses no more than the last few seconds. |
| Privacy | Nothing leaves the computer unless you connect an AI, and then only what it asks for |

Checked at every stage: types, tests, a full walk through the app in a real browser, a comparison of exported files, a clean install, and GitHub's checks on Linux and Windows.

## Where the heavy testing runs

Our own computer is small, so nothing large is installed on it. The project is public, so GitHub's standard computers (4 cores, 16 GB of memory, Linux and Windows) test it for free.

| What | On GitHub | Needs |
|---|---|---|
| Tests, build, Windows installer | Yes | Nothing |
| Pictures and videos for the manual | Yes, drawn without a graphics card, so slowly | Nothing |
| Blender, Godot: open every export and compare it | Yes | Nothing, both are free downloads |
| Unity: the same | Probably. To be tried. | A free Unity account, its licence kept as a secret on GitHub |
| Unreal: the same | Possibly. To be tried. It unpacks to more than 50 GB. | A free Epic account linked to GitHub |
| Maya | No | A paid licence. Checked by someone who has it, with a written list. |
| Speed on a real graphics card | No, the free computers have none | A computer that has one |

- The quick checks run on every push. The heavy ones run once a week and on request.
- GitHub allows this only for building and testing this project. It must not be used as a remote desktop or to make someone's animations.
- Keys and licences are never written in the files. Checks that need them don't run for changes sent in by strangers.

## Risks

| Risk | What we do |
|---|---|
| Video capture is less accurate than hoped | Trial first, honest marks on uncertain frames, and easy correcting |
| A video model's licence changes or forbids sold work | Only models checked first-hand. The licence is kept with the version we use. |
| Unreal or Unity change how they read files | A written checklist, repeated for each new engine version |
| Small local AI models pick the wrong tool | Fewer, simpler tools for them, and measured tasks |
| The app gets too complicated | Simple is the first setting, and every stage is tried by following its manual page |

## Still open

1. Which versions of Unity, Unreal, Godot, Blender or Maya are used? Until we know, the newest stable ones are tested.
2. Real files to test with are promised: a rigged character, an unrigged model and a short video. They stay out of the public project unless their licence allows it.
