# Changes

## 1.1.2, 2026-12-29

A small update for slow computers. Limber for Windows installs it by itself when you choose **Look for a new version**.

| Your computer | Download |
|---|---|
| Windows 10 or 11 | [Limber-Setup.exe](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-Setup.exe) |
| Mac with an Apple chip, M1 or newer | [Limber-mac-apple-silicon.dmg](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-apple-silicon.dmg) |
| Mac with an Intel chip | [Limber-mac-intel.dmg](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-intel.dmg) |
| Ubuntu, Debian, Mint | [Limber-linux-x64.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.deb) |
| Fedora, Arch and other Linux | [Limber-linux-x64.AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.AppImage) |
| Linux on ARM | [.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.deb) or [AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.AppImage) |
| Anything with Chrome, Edge or Brave | [Open it in the browser](https://md8-habibullah.github.io/limber-animation-studio/) |

- On a very slow computer, an AI app that works while Limber is closed no longer stops the start after a minute and a half. Limber goes on starting and tells the AI app to ask again.
- The app for Intel Macs was used in full on a Mac with an Apple chip, which translates it. All of the studio worked there. A real Intel Mac has still not been tried.
- The apps are not signed, so Windows and macOS warn at the first start. The [manual](https://github.com/md8-habibullah/limber-animation-studio/blob/main/docs/manual/start.md) shows what to press.

## 1.1.1, 2026-12-28

Limber for Mac and Linux, and a welcome for everyone who is new. Version 1.1.0 was held back by a test, so all of it comes with this one.

| Your computer | Download |
|---|---|
| Windows 10 or 11 | [Limber-Setup.exe](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-Setup.exe) |
| Mac with an Apple chip, M1 or newer | [Limber-mac-apple-silicon.dmg](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-apple-silicon.dmg) |
| Mac with an Intel chip | [Limber-mac-intel.dmg](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-intel.dmg) |
| Ubuntu, Debian, Mint | [Limber-linux-x64.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.deb) |
| Fedora, Arch and other Linux | [Limber-linux-x64.AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.AppImage) |
| Linux on ARM | [.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.deb) or [AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.AppImage) |
| Anything with Chrome, Edge or Brave | [Open it in the browser](https://md8-habibullah.github.io/limber-animation-studio/) |

- The first start welcomes you with four ways to begin: a look around, a first animation, your own character, or a video. **Skip** puts it away for good, and **Help** brings it back.
- When the page is loaded again in the middle, the look around and the first animation go on at the same step.
- Limber starts in a browser that blocks storage. Before, it did not start there.
- The app starts on a computer without a working graphics driver too: the processor draws instead, which is slower. If there is no 3D at all, it says so and tells what to do.
- On an Intel Mac, a test installed and started the app and used its program for AI apps. The computer for that test has no 3D graphics, so the studio itself has not been seen on a real Intel Mac yet.
- The apps are not signed, so Windows and macOS warn at the first start. The [manual](https://github.com/md8-habibullah/limber-animation-studio/blob/main/docs/manual/start.md) shows what to press.
- On a Mac and Linux, **Look for a new version** gives the link to the file that fits the computer. On Windows it installs the new version by itself, as before.

## 1.0.0, 2026-12-28

The first full release. The app works as in 0.4.3, so projects, saved animations and settings stay as they are.

- **On Windows:** download `Limber-Setup.exe` below and open it. Windows may warn about an unknown publisher, because the installer is not signed: choose **More info**, then **Run anyway**. Limber 0.4 finds this version by itself.
- **On a Mac or Linux:** [open Limber in Chrome, Edge or Brave](https://md8-habibullah.github.io/limber-animation-studio/). There is nothing to install.
- **For AI apps:** `limber.mcpb` is for the Claude desktop app, and `limber-ai.zip` is for the others. The [manual](https://github.com/md8-habibullah/limber-animation-studio/blob/main/docs/manual/ai.md) shows each step.
- Yousuf Abdullah, whose idea Limber was, is named as collaborator.

Good to know.

- Exports are opened in Blender and Godot by a test. They have not been tried in Unity, Unreal or Maya yet.
- Movement read from a video is a beginning that needs some work by hand.

## 0.4.3, 2026-12-28

Help for newcomers.

- A guide leads a new user through a first animation, one step at a time, with a mark on the button to press.
- **How to**, on every panel, shows the steps for the tool that is open, with the same red numbers on the real buttons.
- Every button, slider and list says what it does when the pointer rests on it, and which key does the same.
- **Help**, at the top, holds the guide, the manual and the list of keys. **View** brings the camera back with the mouse.
- Joints have the names people use, such as "Left hand". The names from the file stay beside them in the list of joints, and exported files keep them.
- **Look at the face**, in the Face tool, brings the camera close to the expression.
- A project file can get a name of its own in every browser. Before, some of them always saved `project.limber`.
- After **Keep** a message says that **Save** puts the animation in My animations.
- A new balloon in a comic begins beside the head and points at it.
- There is a [page about Limber](https://md8-habibullah.github.io/limber-animation-studio/about/) with a film of 40 seconds.

Put right.

- An arrow or a ring can be dragged wherever you grab it. Before, the camera turned instead when another joint lay behind it.
- A key that is dragged lands on the frame under the pointer. In a low window it could land one frame early.
- What you changed in the last second before closing the page is kept.
- The search box of the library is empty again when you change the tab, so it no longer hides your own animations.
- **Setup** opens with your characters and the two ways to bring one in.
- An animation that an animal refuses is no longer marked as the chosen one.
- A key pressed at the moment a box closes is heard. Before, a quick save after choosing something under **Find** could be lost without a word.
- On Windows, a file that a virus scanner still holds is saved a moment later instead of failing.

## 0.4.2, 2026-12-28

The Windows app can be downloaded again. This version has everything new in 0.4.1 too: animals that bring their own skeleton, a better skeleton for animals without one, and many repairs.

- AI apps can work with the closed desktop app on a Linux computer without a screen.
- The test of the installer checks an update the way it happens on everyone's computer.

## 0.4.1, 2026-12-28

Animals that bring their own skeleton.

- **An animal on four legs keeps its skeleton and its animations.** Limber finds the legs by where they stand, whatever the bones are called. Horses, cows, deer, dogs and foxes from well-known free packs come in with all their animations.
- Many characters are made with feet that hang from nothing. They are joined to the legs, and their animations stay as they were. Blocky animals with one bone for each leg get a knee and a foot.
- A walk, trot or gallop made here works on them: the feet are put on the floor for each animal's own legs.
- An animation that a file holds twice under two names comes in once.

A better skeleton for models of animals without one.

- Which end is the front, where the back and the tail begin and where the feet are is found much more surely. It was tried on 79 free models.
- The skin bends more smoothly where the legs meet the body.
- Some animals turned round and tucked up their front legs after they got their skeleton. They don't any more.

Put right.

- Mirroring swaps the sides of skeletons whose bones are called `LegL` and `LegR`, or have no names that tell the side.
- A key set on a joint under an additive layer keeps the pose you see. Deleting a key at one end of a loop deletes its twin at the other end.
- Keys that are dragged together stop together at the ends of the timeline.
- Opening a project no longer brings back an older version of what you changed since, and says what it kept.
- Animations that begin late in their file, or hold a single pose, come in as they should.
- A film with gaps, where the person was hidden for a while, no longer gives broken numbers at Calm 0. A person who comes back elsewhere in the picture is found again.
- When a Limber window goes to sleep or closes, the work of an AI app goes on in another one.
- With folders chosen for AI apps, a `.blend` file cannot take along pictures from outside them.
- The Windows installer is made and tried on GitHub before the release is shown.
- The manual was checked against the app, step by step, and corrected.

## 0.4.0, 2026-12-28

Animation from a video.

- **Video** reads the movement of a person out of a film: body, hands, fingers and face. It runs on your computer, and the video is not sent anywhere.
- Follow one person, or read up to four at once.
- Choose the part you want, and correct afterward: calmer, on the spot, feet held, or straightened when the camera looked down. None of that reads the film again.
- Places where an arm or leg was hidden are red on the timeline.
- AI apps can do it too, with `animate_from_video`.

Faces.

- **Face** has twelve expressions, 52 sliders for single parts, blinking, eyes that follow the camera or a hand, and lips that move with a sound.
- Characters with face shapes keep them when they come in, and their movement goes out in GLB and FBX files. Without face shapes, the joints of jaw and eyes are turned.
- A mannequin with a face to try it with.

Animals of your own.

- **A model of an animal on four legs gets a skeleton**, with a walk, a trot and a gallop. Choose "It walks on four legs" when you bring it in. AI apps can do it too.

A whole workspace.

- **Workspaces**: Setup, Animate, Browse and Scene, and your own. Panels can be moved, made wider, hidden and put back.
- **Joints**: a picture of the body to click on, a tree of all joints, and changing only a part of the body.
- **The timeline** has three sheets: keys, curves, and strips that put animations one after another or on a part of the body.
- **Between** makes poses that lie between two keys, moves joints earlier or later, holds poses as drawn animation does, and turns any animation into a few keys.
- **Poses** you keep can be used on every character.
- **Sound** on the timeline, also in exported videos, and a **video beside the character** to copy from.
- **View**: four views at once, silhouette, wires, ghosts and motion trails, steps for turning and moving, and typing exact numbers.
- **Surface** changes colors, pictures and shine of a character.
- **The library** shows a movement when you point at it, and has tags and favorites.
- **Simple** hides what a beginner does not need. The keys can be changed, also to those of Blender.
- The manual has eleven new pages, among them a walk made from nothing.
- A pose that is copied now includes how high the hips are, and pasting it leaves the poses on other frames as they are.

A Windows app.

- **Limber-Setup.exe** installs Limber on Windows, for you alone and without anything else to install. It works offline, opens `.limber` files with a double-click, and looks for a newer version when you ask.
- **Your work is stored by itself**, in the browser too. After a crash or a closed window, Limber opens as it was a moment before.
- **Files from Blender** (`.blend`) open directly in the Windows app and for AI apps, with the Blender on the same computer. Rigs for animators, such as those made with Rigify, get a clean skeleton with their animations.
- **AI apps** need no Node.js with the Windows app: the steps behind the **AI** button have the right place in them, and work goes on out of sight while the app is closed.
- **A project file can be saved again and again** to the same place, also in Chrome, Edge and Brave. Ctrl+Shift+S does it.
- Exports of several files can go straight into a folder, such as the Assets folder of a Unity project.
- Skeletons made with Blender's Rigify are understood by their names.

Files that fit the first time.

- **FBX files faced backward in Blender**, and may have in Unity and Unreal, since the file named the wrong side as the front. Characters exported with earlier versions should be exported again.
- **Export** asks where the file is going, and sets the kind of file, size, direction and joint names for Unity, Unreal 5 and 4, Godot, Blender, Maya, the web and VRM avatars.
- Unity, Unreal and Godot files can come with a small script that sets up loops, the rig and root motion by itself, and a text with the steps.
- New kinds of file: **BVH**, **VRMA** and **MP4**.
- Only a part of an animation, a file for each animation, and names by a pattern such as `{character}@{name}`.
- A GLB without a character now holds a real skeleton in Blender and Godot.
- Files are opened in Blender and Godot by automatic checks every week. [What is checked](docs/ENGINE-CHECKS.md).
- Skeletons whose thumbs are named as in Godot or VRM are matched to the right thumb bones.

## 0.3.0, 2026-12-28

Your AI app can work in Limber.

- **AI control** through MCP, for Claude, Claude Code, ChatGPT, Codex, Cursor, Antigravity, Gemini CLI and other apps that know it. An AI can bring in and rig characters, find and change animations, pose from scratch, look at pictures and measurements of its work, and export files.
- It works in the open app, where you see each change, can stop it at once and undo it, and also while Limber is closed.
- `limber.mcpb` adds it to the Claude desktop app. `limber-ai.zip` is for all others. The **AI** button shows the steps for each app, ready to copy, and so does [the manual](docs/manual/ai.md).
- It reads and writes only in folders you allow, never replaces a file unless you allow it, and can't delete without your click.
- A written guide for AI apps: how to look at a result, pose, make movement believable, and set up files for Unity, Unreal, Godot, Blender and Maya.

Faster by hand, too.

- **Ctrl+K** searches everything Limber can do. **?** shows all keys, and **F1** opens the manual.
- New keys for import, export, save and open, for copying and pasting a pose, also flipped, for the key before and after, and for looking from the front, the side and above.
- Search finds animations by other words too: "run" finds the jog and the sprint, "attack" the punches and swords.
- **Shape** can change the speed of some frames only and hold a pose for a moment, while the rest stays as it was.
- **Fall** can be told to end on the back, the front or a side.
- **FBX files of characters with a scaled skeleton** had a body 100 times too small. That includes many characters that were made with Mixamo and saved as GLB. If you exported one with 0.2.0, export it again.
- Every exported file is now also checked for the body, and no longer for its bones only.
- **Pose** has ready hand shapes, such as a fist, pointing and a thumb up, while a hand or finger is picked.
- A page that is still open after an update says so when it needs a part that is gone.
- Animations you bring in are recognised as loops when they repeat.
- A second character with the same name gets a number.
- **Stop planted feet from sliding** no longer holds a foot back during the quick low step of a lunge, holds a foot that slips along the floor in one place, and leaves the feet of someone who lies on the floor alone.
- Falls look more like a body: hips and back bend backward only as far as real ones do.
- Giving a skeleton to a very detailed model takes about a third less time.
- Limber says so when a model without a skeleton is a thing, such as a sword, and no body.

Work saved with earlier versions opens as before.

## 0.2.0, 2026-12-27

Bringing in your own characters.

- Two ways in: **Rigged character** keeps its skeleton, and **Unrigged model** gets one here. A file that comes the wrong way is noticed, and the right way is offered.
- Skeletons from Mixamo, Unreal, Unity, Reallusion, VRM and Rigify are matched by name, and others by the shape of the body. For the rest, a screen lets you pair the bones, and the answer is remembered.
- New skeletons are made much better: joints are found by fitting a body into the model, all ten fingers bend on their own, and models that lie down, look away or have the wrong size are put right.
- Joints Limber is unsure of are yellow. Hands can be seen close up, and the result can be tried in motion before it is kept.
- Swords, sticks and large hats are kept apart from the body and stay stiff in the hand or on the head.
- ZIP files, whole folders and many files at once, also by dropping or pasting them anywhere on the window, with a report of what came in.
- New kinds of files: glTF, VRM, VRMA, BVH, DAE and USD, compressed GLB files (Draco, Meshopt, KTX2), and TGA, DDS and TIFF pictures.
- A Characters tab with pictures, where you rename, delete, show and hide pieces, and move joints again.
- A [manual](docs/manual/README.md) with numbered pictures.

Work saved with 0.1.0 opens as before.

## 0.1.0, 2026-12-27

The first version.

- Pose characters by hand, with layers, curves, copy and flip
- Change the timing, manner and weight of an animation, and join several into one
- Falls worked out by physics, with getting up again
- Weapons and props in the hands, and first and third person views
- Live steering, recorded as takes
- Sprite sheets in up to eight directions
- Horse, deer, dog, cat and bear, with seven gaits
- Scenes with a cast, camera shots and a storyboard
- Comic pages with panels and balloons, saved as PDF
- GLB, FBX and OBJ import, with a skeleton made for models that have none
- FBX, GLB, WebM and PNG export
- 85 animations and two characters to start from
