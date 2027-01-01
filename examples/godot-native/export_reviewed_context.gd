extends MainLoop
## Fixed metadata-only worker. It never creates a SceneTree or loads a scene,
## and returns a bounded dependency mapping to the local CLI over stdout.
const RESULT := "SIMCONTEXT_GODOT_RESULT:"
const FAILURE := "SIMCONTEXT_GODOT_ERROR:"

func dependency_path(raw: String) -> String:
	var parts := raw.split("::")
	if parts[0].begins_with("res://"):
		return parts[0]
	if parts[0].begins_with("uid://"):
		var uid := ResourceUID.text_to_id(parts[0])
		if uid != ResourceUID.INVALID_ID and ResourceUID.has_id(uid):
			return ResourceUID.get_id_path(uid)
		if parts.size() == 3 and parts[2].begins_with("res://"):
			return parts[2]
	return ""

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 1 or not args[0].is_absolute_path() or not args[0].ends_with(".json"):
		print(FAILURE + "invalid-selection")
		return
	var file := FileAccess.open(args[0], FileAccess.READ)
	if file == null or file.get_length() == 0 or file.get_length() > 262144:
		print(FAILURE + "invalid-selection")
		return
	var selection: Variant = JSON.parse_string(file.get_as_text())
	file.close()
	if not selection is Dictionary or selection.size() != 2 or not selection.has("approved") or not selection.has("inspect"):
		print(FAILURE + "invalid-selection")
		return
	if not selection.approved is Array or not selection.inspect is Array or selection.approved.size() == 0 or selection.approved.size() > 32 or selection.inspect.size() == 0:
		print(FAILURE + "invalid-selection")
		return
	var approved := {}
	var text_paths := {}
	for path: Variant in selection.approved:
		if not path is String or not path.begins_with("res://") or not (path.ends_with(".tscn") or path.ends_with(".tres") or path.ends_with(".gd") or path.ends_with(".cs")) or approved.has(path):
			print(FAILURE + "invalid-selection")
			return
		approved[path] = true
		if not (path.ends_with(".gd") or path.ends_with(".cs")):
			text_paths[path] = true
	var inspected := {}
	for path: Variant in selection.inspect:
		if not path is String or not text_paths.has(path) or inspected.has(path):
			print(FAILURE + "invalid-selection")
			return
		inspected[path] = true
	if inspected.size() != text_paths.size():
		print(FAILURE + "invalid-selection")
		return
	var rows: Array[Dictionary] = []
	for path: String in selection.inspect:
		if not ResourceLoader.exists(path):
			print(FAILURE + "missing-resource")
			return
		var dependencies: Array[String] = []
		for raw in ResourceLoader.get_dependencies(path):
			var resolved := dependency_path(raw)
			if not approved.has(resolved):
				print(FAILURE + "unapproved-dependency")
				return
			if not dependencies.has(resolved):
				dependencies.append(resolved)
			if dependencies.size() > 10:
				print(FAILURE + "dependency-limit")
				return
		dependencies.sort()
		rows.append({"path": path, "dependencies": dependencies})
	var version := Engine.get_version_info()
	var engine_version := {
		"major": version.major,
		"minor": version.minor,
		"patch": version.patch,
		"status": version.status,
		"build": version.build,
		"hash": version.hash
	}
	print(RESULT + JSON.stringify({"engineVersion": engine_version, "rows": rows}))

func _process(_delta: float) -> bool:
	return true
