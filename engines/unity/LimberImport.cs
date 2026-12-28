// Sets up files from Limber when Unity imports them for the first time: people as Humanoid, loops
// as loops, and animations that stay on the spot or travel as they did in Limber.
//
// Keep this file in a folder named "Editor" anywhere under Assets. Once in a project is enough.
// It only touches models that lie beside a "limber.json", and only on their first import, so
// whatever you change later stays.

using System;
using System.IO;
using UnityEditor;
using UnityEngine;

public class LimberImport : AssetPostprocessor
{
    [Serializable] class Clip { public string name; public bool loop; public bool on_the_spot; }
    [Serializable] class Item { public string file; public bool character; public Clip[] clips; }
    [Serializable] class Sheet { public bool person; public string root; public Item[] files; }

    Item item;
    Sheet sheet;

    bool Find()
    {
        if (!assetImporter.importSettingsMissing) return false;
        string list = Path.Combine(Path.GetDirectoryName(assetPath), "limber.json");
        if (!File.Exists(list)) return false;
        sheet = JsonUtility.FromJson<Sheet>(File.ReadAllText(list));
        item = Array.Find(sheet.files ?? new Item[0], f => f.file == Path.GetFileName(assetPath));
        return item != null;
    }

    void OnPreprocessModel()
    {
        if (!Find()) return;
        var model = (ModelImporter)assetImporter;
        model.animationType = sheet.person ? ModelImporterAnimationType.Human : ModelImporterAnimationType.Generic;
        model.avatarSetup = ModelImporterAvatarSetup.CreateFromThisModel;
        if (!sheet.person && !string.IsNullOrEmpty(sheet.root)) model.motionNodeName = sheet.root;
        model.importCameras = false;
        model.importLights = false;
        model.importAnimation = item.clips != null && item.clips.Length > 0;
    }

    void OnPreprocessAnimation()
    {
        if (!Find() || item.clips == null) return;
        var model = (ModelImporter)assetImporter;
        ModelImporterClipAnimation[] clips = model.defaultClipAnimations;
        for (int i = 0; i < clips.Length; i++)
        {
            Clip clip = Array.Find(item.clips, c => c.name == clips[i].takeName || c.name == clips[i].name)
                ?? (item.clips.Length == clips.Length ? item.clips[i] : null);
            if (clip == null) continue;
            clips[i].name = clip.name;
            clips[i].loopTime = clip.loop;
            // Height and turning stay in the pose. Only the way over the floor moves the object.
            clips[i].lockRootHeightY = true;
            clips[i].keepOriginalPositionY = true;
            clips[i].lockRootRotation = true;
            clips[i].keepOriginalOrientation = true;
            clips[i].lockRootPositionXZ = clip.on_the_spot;
            clips[i].keepOriginalPositionXZ = true;
        }
        model.clipAnimations = clips;
    }
}
