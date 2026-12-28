"""Opens the files Limber made in Blender and compares every bone and the body with what they should be.

blender --background --factory-startup --python-exit-code 1 --python tools/engines/blender.py -- <folder>
"""
import json
import os
import sys

import bpy
from mathutils import Vector

folder = sys.argv[sys.argv.index("--") + 1]
with open(os.path.join(folder, "expected.json"), encoding="utf-8") as f:
    sets = json.load(f)
problems = []
count = 0


def wrong(where, text):
    problems.append(f"{where}: {text}")


def start():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def open_file(path):
    end = path.rsplit(".", 1)[1]
    if end in ("glb", "vrma"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif end == "fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif end == "bvh":
        bpy.ops.import_anim.bvh(filepath=path, global_scale=0.01, use_fps_scale=False, update_scene_fps=True, update_scene_duration=True)


def here(v):
    """Limber has Y up and Blender has Z up."""
    return Vector((v[0], -v[2], v[1]))


def plain(name):
    return name.lower().replace("-loop", "").replace("_loop", "").replace("|", " ").replace("_", " ").replace("@", " ")


def use(armature, action):
    armature.animation_data_create()
    for track in list(armature.animation_data.nla_tracks):
        track.mute = True
    armature.animation_data.action = action
    slots = getattr(action, "slots", None)
    if slots:
        armature.animation_data.action_slot = slots[0]


def compare(where, clip, armature, meshes, first):
    global count
    fps = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
    for seen in clip["seen"]:
        at = first + seen["frame"] / clip["fps"] * fps
        bpy.context.scene.frame_set(int(at), subframe=at - int(at))
        graph = bpy.context.evaluated_depsgraph_get()
        body = armature.evaluated_get(graph) if armature else None
        worst, which = 0.0, ""
        for name, place in seen["bones"].items():
            # A VRMA holds no skin, so its joints come as plain objects.
            bone = body.pose.bones.get(name) if body else bpy.data.objects.get(name)
            if bone is None:
                wrong(where, f"there is no bone {name}")
                return
            is_at = body.matrix_world @ bone.head if body else bone.evaluated_get(graph).matrix_world.translation
            by = (is_at - here(place)).length
            if by > worst:
                worst, which = by, name
        count += 1
        if worst > 0.01:
            wrong(where, f"{which} is {worst * 100:.1f} cm off on frame {seen['frame']}")
            return
        if "low" in seen and meshes:
            points = [m.matrix_world @ v.co for o in meshes for m in [o.evaluated_get(graph)] for v in m.to_mesh().vertices]
            low = Vector([min(p[i] for p in points) for i in range(3)])
            high = Vector([max(p[i] for p in points) for i in range(3)])
            a, b = here(seen["low"]), here(seen["high"])
            should_low, should_high = Vector(map(min, a, b)), Vector(map(max, a, b))
            off = max((low - should_low).length, (high - should_high).length)
            if off > 0.03:
                wrong(where, f"the body is {off * 100:.1f} cm off on frame {seen['frame']}: {low} to {high}, not {should_low} to {should_high}")
                return


for s in sets:
    with_clips = 0
    for file in s["files"]:
        where = f"{s['id']}/{file}"
        start()
        try:
            open_file(os.path.join(folder, s["id"], file))
        except Exception as error:
            wrong(where, f"does not open: {error}")
            continue
        armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
        if len(armatures) != (0 if s["format"] == "vrma" else 1):
            wrong(where, f"has {len(armatures)} skeletons: {[o.name + ' ' + o.type for o in bpy.data.objects][:6]}")
            continue
        armature = armatures[0] if armatures else None
        meshes = [o for o in bpy.data.objects if o.type == "MESH" and armature and o.find_armature() == armature]
        actions = list(bpy.data.actions)
        found = [(c, a) for c in s["clips"] for a in actions if plain(c["name"]) in plain(a.name) or (len(actions) == 1 and plain(c["name"]) in plain(file))]
        if s["mesh"] and not found and not meshes:
            wrong(where, "holds neither the body nor an animation")
        for clip, action in found:
            if armature:
                use(armature, action)
            compare(f"{where} {clip['name']}", clip, armature, meshes, action.frame_range[0])
            long = (action.frame_range[1] - action.frame_range[0]) / (bpy.context.scene.render.fps / bpy.context.scene.render.fps_base)
            if abs(long - (clip["frames"] - 1) / clip["fps"]) > 0.02:
                wrong(where, f"{clip['name']} is {long:.3f} s long and should be {(clip['frames'] - 1) / clip['fps']:.3f} s")
            with_clips += 1
    if with_clips != len(s["clips"]):
        wrong(s["id"], f"{with_clips} of {len(s['clips'])} animations were found")
    print("ok " if not any(p.startswith(s["id"]) for p in problems) else "BAD", s["id"], s["format"], flush=True)

print(f"Blender {bpy.app.version_string}: {count} poses compared, {len(problems)} problem(s)")
for p in problems:
    print("-", p)
if problems:
    sys.exit(1)
