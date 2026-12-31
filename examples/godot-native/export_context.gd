extends SceneTree
## Explicitly approved metadata. The engine discovers dependency edges, not
## resource content, and the MCP server receives only the exported JSON.
const APPROVED := {
	"res://Arena.tscn": {"id": "arena", "kind": "asset", "description": "Arena scene"},
	"res://SpawnRules.tres": {"id": "spawn-rules", "kind": "configuration", "description": "Arena spawn rules"},
	"res://Decor.tres": {"id": "decor", "kind": "asset", "description": "Unrelated decorative palette"}
}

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
	if args.size() != 1 or not args[0].is_absolute_path() or args[0].begins_with("res://") or args[0].begins_with("user://") or not args[0].ends_with(".json"):
		printerr("Choose one new absolute .json output path.")
		quit(2)
		return
	var output := args[0]
	if FileAccess.file_exists(output) or DirAccess.dir_exists_absolute(output):
		printerr("Output exists; choose a new file.")
		quit(2)
		return
	var resources: Array[Dictionary] = []
	var approved_paths := APPROVED.keys()
	approved_paths.sort()
	for path: String in approved_paths:
		if not ResourceLoader.exists(path):
			printerr("An approved resource is missing.")
			quit(2)
			return
		var ids: Array[String] = []
		for dependency in ResourceLoader.get_dependencies(path):
			var resolved := dependency_path(dependency)
			if not APPROVED.has(resolved):
				printerr("A dependency is not in the reviewed resource map. Review the map before exporting.")
				quit(2)
				return
			var dep_id: String = APPROVED[resolved]["id"]
			if not ids.has(dep_id):
				ids.append(dep_id)
		ids.sort()
		var entry: Dictionary = APPROVED[path]
		resources.append({
			"id": entry["id"], "kind": entry["kind"], "version": "1.0",
			"description": entry["description"], "dependencies": ids
		})
	var manifest := {
		"manifestVersion": 1,
		"project": {"id": "godot-arena", "name": "Native Godot Arena", "sdkVersion": "example-1.0", "example": true},
		"resources": resources,
		"documentation": [{"id": "arena", "language": "en", "title": "Arena scene", "excerpt": "Only approved resource metadata and engine-reported external dependency edges are exported."}],
		"config": {"name": "example", "tickRate": 20, "maxPlayers": 8, "resources": ["spawn-rules", "arena", "decor"]},
		"policy": {"tickRate": {"min": 10, "max": 60}, "maxPlayers": {"min": 1, "max": 32}}
	}
	var file := FileAccess.open(output, FileAccess.WRITE)
	if file == null:
		printerr("Cannot create the requested JSON output.")
		quit(1)
		return
	file.store_string(JSON.stringify(manifest, "  ", true) + "\n")
	file.flush()
	file.close()
	print("Exported reviewed Godot resource manifest.")
	quit(0)
