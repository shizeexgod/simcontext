"""Opt-in Unreal Editor package metadata collector candidate.

No engine/process launch, scanning API, asset loads or project writes.
Call capture_selected_packages explicitly from an authorized Editor session.
Only the portable metadata importer and injected-registry tests have run.
"""
import json
import re
from pathlib import Path

MAX_BYTES = 256 * 1024
PACKAGE = re.compile(r"/[A-Za-z0-9_]+(?:/[A-Za-z0-9_]+)+", re.ASCII)
VERSION = re.compile(r"5\.\d{1,2}\.\d{1,3}", re.ASCII)
ENGINE_BUILD = re.compile(r"^(5\.\d{1,2}\.\d{1,3})(?:[-+].*)?$", re.ASCII)
TYPES = {"map", "blueprint", "data", "material", "asset"}


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _keys(obj, expected):
    _require(isinstance(obj, dict) and set(obj) == set(expected), "Unexpected selection fields.")


def _name(value, game_only=False):
    _require(isinstance(value, str) and len(value) <= 150 and PACKAGE.fullmatch(value), "Invalid long package name.")
    _require(not game_only or value.lower().startswith("/game/"), "Only reviewed /Game packages may be selected.")
    return value


def _text(value, limit, minimum=0):
    _require(isinstance(value, str) and minimum <= len(value) <= limit
             and not any(ord(c) < 32 and c not in "\n\r\t" or ord(c) == 127 or 0xD800 <= ord(c) <= 0xDFFF for c in value), "Invalid reviewed text.")
    return value


def _integer(value, minimum, maximum):
    _require(type(value) is int and minimum <= value <= maximum, "Invalid reviewed integer.")


def _validate(selection):
    _keys(selection, ("unrealSelectionVersion", "expectedEngineVersion", "project", "packages", "documentation", "config", "policy"))
    _require(type(selection["unrealSelectionVersion"]) is int and selection["unrealSelectionVersion"] == 1, "Unsupported selection.")
    _require(isinstance(selection["expectedEngineVersion"], str) and VERSION.fullmatch(selection["expectedEngineVersion"]), "Expected exact Unreal 5 version.")
    project = selection["project"]
    _keys(project, ("id", "name", "sdkVersion", "example"))
    _require(isinstance(project["id"], str) and re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,47}", project["id"]), "Invalid project identity.")
    _text(project["name"], 100, 1)
    _text(project["sdkVersion"], 32)
    _require(type(project["example"]) is bool, "Invalid example flag.")
    packages = selection["packages"]
    _require(isinstance(packages, list) and 1 <= len(packages) <= 32, "Select 1–32 packages explicitly.")
    seen = set()
    for item in packages:
        _keys(item, ("packageName", "type"))
        name = _name(item["packageName"], True).lower()
        _require(name not in seen and isinstance(item["type"], str) and item["type"] in TYPES, "Duplicate package or unsupported owner label.")
        seen.add(name)
    docs = selection["documentation"]
    _require(isinstance(docs, list) and len(docs) <= 64, "Too many reviewed documents.")
    bindings = set()
    for doc in docs:
        _keys(doc, ("packageName", "language", "title", "excerpt"))
        name = _name(doc["packageName"], True).lower()
        language = doc["language"]
        _require(isinstance(language, str) and language in {"en", "ru", "fr", "de", "vi", "zh-Hans", "zh-Hant", "pt-BR", "es"}, "Unsupported language.")
        _require(name in seen and (name, language) not in bindings, "Invalid or duplicate document binding.")
        bindings.add((name, language))
        _text(doc["title"], 100)
        _text(doc["excerpt"], 800)
    config = selection["config"]
    _keys(config, ("name", "tickRate", "maxPlayers"))
    _text(config["name"], 64)
    for field in ("tickRate", "maxPlayers"):
        _integer(config[field], -100000, 100000)
    policy = selection["policy"]
    _keys(policy, ("tickRate", "maxPlayers"))
    for interval in policy.values():
        _keys(interval, ("min", "max"))
        _integer(interval["min"], 1, 100000)
        _integer(interval["max"], interval["min"], 100000)


def _read_selection(path):
    _require(path.is_absolute() and path.suffix.lower() == ".json" and path.is_file() and path.resolve() == path, "Use a canonical local selection JSON.")
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    _require(len(raw) <= MAX_BYTES, "Selection exceeds byte limit.")

    def reject_duplicates(pairs):
        out = {}
        for key, value in pairs:
            _require(key not in out, "Duplicate JSON key.")
            out[key] = value
        return out

    selection = json.loads(raw.decode("utf-8"), object_pairs_hook=reject_duplicates)
    _validate(selection)
    return selection


def _refs(registry, name, options, limit):
    result = registry.get_dependencies(name, options)
    _require(result is not None, "Unavailable on-disk dependency metadata; do not assume an empty list.")
    rows = {}
    for item in result:
        value = _name(str(item))
        key = value.lower()
        _require(key not in rows and len(rows) < limit, "Duplicate or over-limit package references.")
        rows[key] = value
    return [rows[key] for key in sorted(rows)]


def _loading(registry):
    # The Python API documents is_loading_assets as an initial search check.
    # Also use is_gathering only if the installed binding explicitly exposes it.
    gathering = getattr(registry, "is_gathering", None)
    return registry.is_loading_assets() or (callable(gathering) and gathering())


def capture_selected_packages(selection_path, output_path, unreal_api=None):
    """Write only a new reviewed-export JSON after explicit package lookups.

    unreal_api injection is for deterministic tests, not a proof of engine use.
    Actual Editor version/build and package availability remain native gates.
    """
    source, output = Path(selection_path), Path(output_path)
    selection = _read_selection(source)
    _require(output.is_absolute() and output.suffix.lower() == ".json"
             and output.parent.is_dir() and output.parent.resolve() == output.parent
             and not output.exists() and not output.is_symlink(), "Choose a new canonical output JSON.")
    if unreal_api is None:
        import unreal as unreal_api
    build = str(unreal_api.SystemLibrary.get_engine_version())
    version = ENGINE_BUILD.fullmatch(build)
    _require(version is not None and version.group(1) == selection["expectedEngineVersion"], "Installed Editor version differs from reviewed selection.")
    registry = unreal_api.AssetRegistryHelpers.get_asset_registry()
    _require(not _loading(registry), "Asset Registry is still gathering; retry once Editor is idle.")
    common = dict(include_game_package_references=True, include_editor_only_package_references=True,
                  include_searchable_names=False, include_soft_management_references=False, include_hard_management_references=False)
    hard = unreal_api.AssetRegistryDependencyOptions(include_hard_package_references=True, include_soft_package_references=False, **common)
    soft = unreal_api.AssetRegistryDependencyOptions(include_hard_package_references=False, include_soft_package_references=True, **common)
    packages = []
    for item in sorted(selection["packages"], key=lambda row: row["packageName"].lower()):
        name = item["packageName"]
        assets = registry.get_assets_by_package_name(name, include_only_on_disk_assets=True, skip_ar_filtered_assets=False)
        _require(assets is not None and len(assets) > 0, "Selected package lacks on-disk Asset Registry metadata.")
        _require(all(str(asset.package_name).lower() == name.lower() for asset in assets), "Package lookup returned a different package.")
        packages.append({"packageName": name, "type": item["type"],
                         "hardPackageReferences": _refs(registry, name, hard, 10),
                         "softPackageReferences": _refs(registry, name, soft, 32)})
    _require(not _loading(registry), "Asset Registry changed while gathering; retry explicitly.")
    export = dict(unrealExportVersion=1, engineVersion=version.group(1), project=selection["project"], packages=packages,
                  documentation=selection["documentation"], config=selection["config"], policy=selection["policy"])
    raw = (json.dumps(export, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    _require(len(raw) <= MAX_BYTES, "Export exceeds byte limit.")
    with output.open("xb") as stream:
        stream.write(raw)
    return export
