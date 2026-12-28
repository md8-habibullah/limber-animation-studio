# Animations, folders and ZIP files

[Manual](README.md) / Animations, folders and ZIP files

**You will learn:** how to bring in many files at once, and animations from other programs.

## The quick way: drop it anywhere

![A file is held over the window](images/files-1-drop.webp)

1. Drag files, a whole folder or a ZIP from your file manager onto the Limber window, and let go. You don't need to unpack a ZIP.
2. If there is more than one character or animation in it, you see a list. Tick what you want (1), then press **Bring in** (2). When a pack has the same model in several kinds of file, only the best one is ticked.

   ![The list of what a ZIP holds](images/files-2-list.webp)

3. A short report says what came in, what was put right and what could not be used, and why.

   ![The report](images/files-3-report.webp)

4. A model without a skeleton waits under **Characters** (1). Choose it and press **Give it a skeleton** when you have time.

   ![A character that waits](images/files-4-waiting.webp)

## Animations only

1. Open **My animations** and press **Import animations**.
2. Choose FBX, GLB, BVH or VRMA files, or a ZIP of them.
3. Click one to play it. It works on every character, not only the one it was made for.

An animation file from Mixamo works with or without its skin.

## What can be brought in

| Kind | Files |
|---|---|
| Characters and models | GLB, glTF, FBX, OBJ, DAE, VRM, USDZ, USD |
| Animations | FBX, GLB, glTF, DAE, BVH, VRMA |
| Pictures on a model | PNG, JPG, WebP, TGA, DDS, KTX2, TIFF, BMP |
| Packed together | ZIP, also one ZIP inside another |
| Limber's own | `.limber` project files |

Compressed GLB files (Draco, Meshopt) work too. Very old FBX files, from before version 7, do not. Limber says so when it meets one.

## What to do with other files

| File | Do this |
|---|---|
| Blender (`.blend`) | The Windows app opens it, when Blender is installed on the same computer. In a browser: in Blender, choose **File, Export, glTF 2.0** and bring in the `.glb`. |
| Maya (`.ma`, `.mb`), 3ds Max (`.max`), Cinema 4D (`.c4d`) | Export it there as FBX |
| Unreal (`.uasset`) | In Unreal, right-click the asset and choose **Asset Actions, Export**, then FBX |
| Unity (`.unitypackage`) | Import it in Unity, then bring in the FBX file it holds |
| RAR, 7z | Unpack it first, then bring in the folder |

## Files from Blender

The Windows app starts your own Blender out of sight and takes over the characters that are visible in the file, with their animations.

- Rigs for animators, such as those made with Rigify, have hundreds of bones that only steer others. Limber leaves those out and keeps the bones that move the body.
- Every action in the file becomes an animation in My animations.
- Scripts inside the file are not run.
- Your `.blend` file is only read, never changed.

## Good to know

- Bring in the whole folder or ZIP rather than one file out of it. Many models keep their pictures in separate files, and Limber finds them by name.
- A ZIP can hold up to 20,000 files and 4 GB, with no file above 1 GB.
- Nothing is uploaded. Your files are read by your own browser and stay on your computer.
- Check the licence of what you download before you use it in sold work. Limber can't do that for you.

**Next:** [The library](library.md)
