"""Brings files from Limber into Unreal Engine, with loops and root motion set as they are in Limber.

In Unreal: Tools, Execute Python Script, and choose this file. The Python Editor Script Plugin has
to be on (Edit, Plugins). Leave this file beside "limber.json" and the FBX files.

Files that hold only animations need a skeleton. If none comes with them, select the skeleton or the
character in the Content Browser first.
"""
import json
import os
import re
import sys

import unreal

HERE = os.path.dirname(os.path.abspath(globals().get("__file__") or sys.argv[0]))


def plain(name):
    return re.sub(r"\W+", "_", name).strip("_") or "Limber"


def bring_in(path, folder, mesh, animations, skeleton):
    options = unreal.FbxImportUI()
    options.set_editor_property("automated_import_should_detect_type", False)
    options.set_editor_property("import_as_skeletal", True)
    options.set_editor_property("import_mesh", mesh)
    options.set_editor_property("import_animations", animations)
    options.set_editor_property("import_materials", mesh)
    options.set_editor_property("import_textures", mesh)
    options.set_editor_property("mesh_type_to_import", unreal.FBXImportType.FBXIT_SKELETAL_MESH if mesh else unreal.FBXImportType.FBXIT_ANIMATION)
    if skeleton:
        options.set_editor_property("skeleton", skeleton)
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", path)
    task.set_editor_property("destination_path", folder)
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    task.set_editor_property("options", options)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    found = [unreal.load_asset(p) for p in task.get_editor_property("imported_object_paths")]
    # Animations come beside the mesh, and are not always in the list.
    for p in unreal.EditorAssetLibrary.list_assets(folder, recursive=False):
        asset = unreal.load_asset(p)
        if asset and asset not in found and os.path.splitext(os.path.basename(path))[0] in asset.get_name():
            found.append(asset)
    return [a for a in found if a]


def skeleton_of(assets):
    for a in assets:
        if isinstance(a, unreal.Skeleton):
            return a
        if isinstance(a, (unreal.SkeletalMesh, unreal.AnimSequence)):
            return a.get_editor_property("skeleton")
    return None


def main():
    with open(os.path.join(HERE, "limber.json"), encoding="utf-8") as f:
        sheet = json.load(f)
    folder = "/Game/Limber/" + plain(sheet["character"])
    files = sorted(sheet["files"], key=lambda f: not f["character"])
    skeleton = None
    if not files[0]["character"]:
        skeleton = skeleton_of(unreal.EditorUtilityLibrary.get_selected_assets())
        if not skeleton:
            raise RuntimeError("These files hold only animations. Select their skeleton in the Content Browser, then run this again.")
    done = 0
    for item in files:
        clips = item["clips"]
        assets = bring_in(os.path.join(HERE, item["file"]), folder, item["character"], bool(clips), skeleton)
        skeleton = skeleton or skeleton_of(assets)
        for a in assets:
            if not isinstance(a, unreal.AnimSequence):
                continue
            clip = next((c for c in clips if plain(c["name"]) in a.get_name()), clips[0] if len(clips) == 1 else None)
            if not clip:
                continue
            a.set_editor_property("enable_root_motion", bool(sheet.get("root")) and not clip["on_the_spot"])
            try:
                a.set_editor_property("loop", clip["loop"])
            except Exception:
                pass  # Unreal 4 has no such setting. There the loop is set where the animation is played.
            unreal.EditorAssetLibrary.save_loaded_asset(a)
            done += 1
    unreal.log("Limber: %d animation(s) are in %s" % (done, folder))


main()
