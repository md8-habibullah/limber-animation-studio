# Getting your animation out

[Manual](README.md) / Getting your animation out

**You will learn:** how to save an animation as a file that fits your program at once.

## The steps

1. Press **Export** at the top right, or **Ctrl+E**.
2. Under **Where is it going?**, choose your program (1). Limber then sets the kind of file, the size, the direction and the names of the joints to fit it. It remembers your choice for the next time.

   ![The export window](images/export-1-window.webp)

3. Under **What**, choose the animation on the stage, all of **My animations**, or a part of the library (2).
4. Leave **Include the character** on for the first file. Turn it off when your project has the character already and only needs the movement.
5. **Keep it on the spot** takes the travel out. Turn it on when your game moves the character itself, which is usual for walks and runs.
6. Press **Export file** (3). The file lands in your downloads.

If you get a ZIP, unpack it first. **Read me first.txt** in it has the steps for your program.

## Then go on with your program

- [Unity](export-unity.md)
- [Unreal Engine](export-unreal.md)
- [Godot](export-godot.md)
- [Blender](export-blender.md)
- [Maya](export-maya.md)

For a web page, load the GLB with three.js, Babylon.js or model-viewer. For VRM avatars, choose **VRM avatars** and open the VRMA file in your avatar program.

## A video to show someone

1. Turn the view until you like it. The video is filmed from there.
2. Choose **Just to watch or post**. **MP4** plays everywhere.
3. Choose how wide it is and how often it plays, then press **Export file**.

**PNG pictures** gives you one picture a frame with a clear background. For the sprite sheet of a 2D game, use **Sprites** in the Labs instead.

## More choices

![The folded part of the export window](images/export-2-more.webp)

| Choice | What it does |
|---|---|
| Format | Another kind of file, where your program takes more than one |
| Joint names | Names from another program. Only for characters whose skeleton was made in Limber. Your own characters always keep their names. |
| First frame, Last frame | Saves only a part |
| A file for each animation | Every animation goes into its own file, and the character into one more |
| File name | A pattern. `{name}` is the animation, `{character}` the character, `{n}` a running number, `{fps}` the frames a second, and `{for}` the program. |

## What the kinds of file hold

| File | Holds | Good for |
|---|---|---|
| FBX | Character and animations | Unity, Unreal, Maya |
| GLB | Character and animations | Godot, Blender, the web |
| BVH | One skeleton with one animation, no body | Old and unusual programs |
| VRMA | The movement of a person, no body | VRM avatars |
| MP4, WebM | A video | Watching and posting |

Limber opens every model file again after writing it and compares the bones and the body with what is on the stage. If something differs, it tells you.

**Next:** choose your program in the list above, or read about [letting an AI work in Limber](ai.md).
