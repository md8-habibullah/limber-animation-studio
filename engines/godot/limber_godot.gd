@tool
extends EditorScript
## Puts the animations of files from Limber into one AnimationLibrary, with loops set as in Limber.
##
## Copy the whole folder into the project and let Godot import it. Then open this file in the script
## editor and choose File, Run. "animations.res" appears beside it. In any AnimationPlayer of a
## character with the same skeleton: Animation, Manage Animations, Load Library.


func _run() -> void:
	var folder: String = get_script().resource_path.get_base_dir()
	var made := build(folder)
	print("Limber: %d animations are in %s" % [made.get_animation_list().size(), folder.path_join("animations.res")])


static func build(folder: String) -> AnimationLibrary:
	var sheet: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(folder.path_join("limber.json")))
	var library := AnimationLibrary.new()
	for item: Dictionary in sheet["files"]:
		if (item["clips"] as Array).is_empty():
			continue
		var scene: Node = (load(folder.path_join(item["file"])) as PackedScene).instantiate()
		var player: AnimationPlayer = scene.find_children("*", "AnimationPlayer", true, false)[0]
		for name in player.get_animation_list():
			var animation: Animation = player.get_animation(name).duplicate(true)
			for clip: Dictionary in item["clips"]:
				if plain(clip["name"]) == plain(name):
					animation.loop_mode = Animation.LOOP_LINEAR if clip["loop"] else Animation.LOOP_NONE
			library.add_animation(name, animation)
		scene.free()
	ResourceSaver.save(library, folder.path_join("animations.res"))
	return library


## Godot takes the word that marks a loop off the name.
static func plain(name: String) -> String:
	return name.to_lower().trim_suffix("loop").rstrip("-_ ").validate_node_name()
