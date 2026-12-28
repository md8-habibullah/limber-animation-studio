extends SceneTree
## Opens the files Limber made in Godot and compares every bone with what it should be.
##
## Copy the made files into "files" in this project, then:
##   godot --headless --path tools/engines/godot --import
##   godot --headless --path tools/engines/godot --script check.gd

var problems: PackedStringArray = []
var count := 0


func _initialize() -> void:
	run()


func run() -> void:
	await process_frame
	var sets: Array = JSON.parse_string(FileAccess.get_file_as_string("res://files/expected.json"))
	for made: Dictionary in sets:
		if made["format"] != "glb":
			continue
		var before := problems.size()
		var found := 0
		for file: String in made["files"]:
			found += check_file(made, file)
		if found != (made["clips"] as Array).size():
			wrong(made["id"], "%d of %d animations were found" % [found, (made["clips"] as Array).size()])
		if made["target"] == "godot":
			check_helper(made)
		print("ok  " if problems.size() == before else "BAD ", made["id"])
	print("Godot %s: %d poses compared, %d problem(s)" % [Engine.get_version_info()["string"], count, problems.size()])
	for problem in problems:
		print("- ", problem)
	quit(1 if problems.size() else 0)


func wrong(where: String, text: String) -> void:
	problems.append("%s: %s" % [where, text])


func check_file(made: Dictionary, file: String) -> int:
	var where := "%s/%s" % [made["id"], file]
	var packed := load("res://files/%s/%s" % [made["id"], file]) as PackedScene
	if packed == null:
		wrong(where, "does not open")
		return 0
	var scene := packed.instantiate()
	root.add_child(scene)
	var found := 0
	var skeletons := scene.find_children("*", "Skeleton3D", true, false)
	if skeletons.size() != 1:
		wrong(where, "has %d skeletons" % skeletons.size())
	else:
		var skeleton: Skeleton3D = skeletons[0]
		var players := scene.find_children("*", "AnimationPlayer", true, false)
		var meshes := scene.find_children("*", "MeshInstance3D", true, false)
		if made["mesh"] and players.is_empty() and meshes.is_empty():
			wrong(where, "holds neither the body nor an animation")
		for clip: Dictionary in made["clips"]:
			for player: AnimationPlayer in players:
				for name in player.get_animation_list():
					if plain(name) == plain(clip["name"]):
						compare(where, clip, skeleton, player, name, made["target"] == "godot")
						found += 1
	root.remove_child(scene)
	scene.free()
	return found


static func plain(name: String) -> String:
	return name.to_lower().replace("_", " ").trim_suffix("loop").rstrip("- ")


func compare(where: String, clip: Dictionary, skeleton: Skeleton3D, player: AnimationPlayer, name: String, loops: bool) -> void:
	var animation := player.get_animation(name)
	if loops and (animation.loop_mode != Animation.LOOP_NONE) != clip["loop"]:
		wrong(where, "%s should %sbe a loop" % [name, "" if clip["loop"] else "not "])
	var long: float = (clip["frames"] - 1) / clip["fps"]
	if absf(animation.length - long) > 0.02:
		wrong(where, "%s is %.3f s long and should be %.3f s" % [name, animation.length, long])
	animation.loop_mode = Animation.LOOP_NONE
	player.play(name)
	for seen: Dictionary in clip["seen"]:
		player.seek(seen["frame"] / clip["fps"], true)
		var worst := 0.0
		var which := ""
		for bone_name: String in seen["bones"]:
			var bone := skeleton.find_bone(bone_name.replace(":", "_"))
			if bone < 0:
				wrong(where, "there is no bone %s" % bone_name)
				return
			var place: Array = seen["bones"][bone_name]
			var at := skeleton.global_transform * skeleton.get_bone_global_pose(bone).origin
			var by := at.distance_to(Vector3(place[0], place[1], place[2]))
			if by > worst:
				worst = by
				which = bone_name
		count += 1
		# Godot leaves out keys that change little, so it is not as close as the file.
		if worst > 0.02:
			wrong(where, "%s: %s is %.1f cm off on frame %d" % [name, which, worst * 100, seen["frame"]])
			return


## The script that goes out with the files has to make one library of all of them.
func check_helper(made: Dictionary) -> void:
	var folder := "res://files/%s" % made["id"]
	var helper := load(folder.path_join("limber_godot.gd")) as GDScript
	if helper == null:
		wrong(made["id"], "limber_godot.gd does not load")
		return
	var library: AnimationLibrary = helper.call("build", folder)
	if library.get_animation_list().size() != (made["clips"] as Array).size():
		wrong(made["id"], "the library has %d animations" % library.get_animation_list().size())
	if not ResourceLoader.exists(folder.path_join("animations.res")):
		wrong(made["id"], "animations.res was not written")
	for clip: Dictionary in made["clips"]:
		for name in library.get_animation_list():
			if plain(name) == plain(clip["name"]) and (library.get_animation(name).loop_mode != Animation.LOOP_NONE) != clip["loop"]:
				wrong(made["id"], "%s in the library should %sbe a loop" % [name, "" if clip["loop"] else "not "])
