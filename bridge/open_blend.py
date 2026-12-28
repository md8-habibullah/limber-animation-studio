"""Saves the file that is open in Blender as a GLB, for bringing it into Limber.

Limber starts it like this:
  blender --background --factory-startup --disable-autoexec FILE.blend --python-exit-code 1 --python open_blend.py -- OUT.glb
"""
import re
import sys
import bpy

out = sys.argv[sys.argv.index("--") + 1]
scene = bpy.context.scene


def curves(action):
    """The curves of an action. Newer versions of Blender keep them in layers."""
    if hasattr(action, "fcurves"):
        yield from action.fcurves
        return
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                yield from bag.fcurves


def wear(thing, action):
    """Has an object play an action."""
    data = thing.animation_data or thing.animation_data_create()
    data.action = action
    if getattr(data, "action_slot", 0) is None and len(data.action_suitable_slots):
        data.action_slot = data.action_suitable_slots[0]


def is_steered(rig):
    """A rig for animators has many bones that only steer others. The body hangs on the rest."""
    deform = sum(b.use_deform for b in rig.data.bones)
    return deform >= 10 and len(rig.data.bones) - deform > 12


def plain(name):
    return re.sub(r"^(DEF|ORG|MCH|CTRL|TGT)[-_.]", "", name)


def simple(rig, meshes):
    """Builds a skeleton of only the bones that move the body, one hanging from the other, and copies every action onto it."""
    bones = [b for b in rig.data.bones if b.use_deform]
    mine = {b.name for b in bones}
    twin = {}
    for b in bones:
        twin.setdefault(plain(b.name), b.name)

    def above(bone):
        up = bone.parent
        while up:
            if up.name in mine:
                return up.name
            # What steers a bone often has the same name with another beginning.
            other = twin.get(plain(up.name))
            if other and other != bone.name:
                return other
            up = up.parent
        return None

    parents = {b.name: above(b) for b in bones}
    for b in bones:
        # Nothing may hang from itself, however many bones are between.
        seen, up = {b.name}, parents[b.name]
        while up and up not in seen:
            seen.add(up)
            up = parents[up]
        if up:
            parents[b.name] = None
    roots = [b for b in bones if not parents[b.name]]
    if len(roots) > 1:
        def below(name):
            return sum(1 for b in bones if parents[b.name] == name or (parents[b.name] and below_of(b.name, name)))

        def below_of(name, top):
            while name:
                name = parents[name]
                if name == top:
                    return True
            return False

        # The hips are the piece with the most below it. The others go to the nearest joint of that piece.
        main = max(roots, key=lambda r: below(r.name))
        body = [b for b in bones if b == main or below_of(b.name, main.name)]
        for r in roots:
            if r != main:
                parents[r.name] = min(body, key=lambda b: min((r.head_local - b.head_local).length, (r.head_local - b.tail_local).length)).name

    names = {}
    for b in bones:
        name = plain(b.name)
        names[b.name] = name if name not in names.values() else b.name

    data = bpy.data.armatures.new(rig.name)
    made = bpy.data.objects.new(rig.name, data)
    scene.collection.objects.link(made)
    made.matrix_world = rig.matrix_world.copy()
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = made
    made.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for b in bones:
        e = data.edit_bones.new(names[b.name])
        e.head, e.tail = b.head_local, b.tail_local
        e.matrix = b.matrix_local
        e.length = b.length
    for b in bones:
        if parents[b.name]:
            data.edit_bones[names[b.name]].parent = data.edit_bones[names[parents[b.name]]]
    bpy.ops.object.mode_set(mode="POSE")
    for b in bones:
        follow = made.pose.bones[names[b.name]].constraints.new("COPY_TRANSFORMS")
        follow.target, follow.subtarget = rig, b.name

    moves = [a for a in bpy.data.actions if any(c.data_path.startswith('pose.bones["') and c.data_path.split('"')[1] in rig.pose.bones for c in curves(a))]
    copies = []
    for action in moves:
        name = action.name
        wear(rig, action)
        first, last = (int(round(v)) for v in action.frame_range)
        if last <= first or last - first > 20000:
            continue
        if made.animation_data:
            made.animation_data.action = None
        bpy.ops.nla.bake(frame_start=first, frame_end=last, step=1, only_selected=False, visual_keying=True, clear_constraints=False, clear_parents=False, use_current_action=False, bake_types={"POSE"})
        copy = made.animation_data.action
        action.name = f"{name} (rig)"
        copy.name = name
        copies.append(copy)
    for b in made.pose.bones:
        while b.constraints:
            b.constraints.remove(b.constraints[0])
    bpy.ops.object.mode_set(mode="OBJECT")
    if made.animation_data:
        made.animation_data.action = copies[0] if copies else None
    for action in moves:
        bpy.data.actions.remove(action)

    for mesh in meshes:
        for m in mesh.modifiers:
            if m.type == "ARMATURE" and m.object == rig:
                m.object = made
        if mesh.parent == rig:
            place = mesh.matrix_world.copy()
            if mesh.parent_type == "BONE" and mesh.parent_bone in names:
                mesh.parent, mesh.parent_type, mesh.parent_bone = made, "BONE", names[mesh.parent_bone]
            else:
                mesh.parent, mesh.parent_type = made, "OBJECT"
            mesh.matrix_world = place
        for group in mesh.vertex_groups:
            if group.name in names:
                group.name = names[group.name]
    return made


if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
meshes = [o for o in scene.objects if o.type == "MESH" and o.visible_get()] or [o for o in scene.objects if o.type == "MESH"]
rigs = [o for o in scene.objects if o.type == "ARMATURE" and (not meshes or any(m.type == "ARMATURE" and m.object == o for mesh in meshes for m in mesh.modifiers) or any(mesh.parent == o for mesh in meshes))]
for rig in rigs[:]:
    if is_steered(rig):
        # Only a rig that rests in its first pose can be copied bone by bone.
        rig.data.pose_position = "POSE"
        rigs[rigs.index(rig)] = simple(rig, meshes)
bpy.ops.object.select_all(action="DESELECT")
for thing in meshes + rigs:
    thing.hide_set(False)
    thing.select_set(True)

wanted = dict(
    filepath=out, export_format="GLB", export_yup=True, export_skins=True, export_morph=True, export_cameras=False, export_lights=False, use_selection=True,
    export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True, export_def_bones=False, export_rest_position_armature=True, export_extras=False,
)
# Not every version of Blender knows every setting.
known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
bpy.ops.export_scene.gltf(**{k: v for k, v in wanted.items() if k in known})
print("LIMBER DONE")
