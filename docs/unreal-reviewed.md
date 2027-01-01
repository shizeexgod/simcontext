# Unreal Engine: reviewed package metadata foundation (experimental)

This is a portable **metadata importer**, not native engine integration.
The shipped Arena fixture is authored synthetic metadata, not a capture
from Unreal Editor or a real game. It demonstrates how reviewed
long package names and package-level references map into SimContext.
No Editor executable, Unreal assets, Blueprint graph, source bodies or
project scans are required or used.

Official Unreal Editor interfaces for a future explicitly authorised
native exporter: [Python editor scripting](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python),
[Asset Registry](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/AssetRegistry?application_version=5.5),
[dependency categories](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/AssetRegistryDependencyOptions),
[asset data](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/AssetData?application_version=5.8).
Those APIs report package-level metadata and distinguish dependency
types. A future exporter must verify registry readiness, engine version
and explicit reviewed package selection in a user-authorised Editor session.
Do not infer runtime load order or Blueprint-level symbol relationships
from registry references.

## Portable import

```sh
simcontext --import-unreal examples/unreal-reviewed/reviewed-export.json > unreal-manifest.json
simcontext --check-unreal-export examples/unreal-reviewed/reviewed-export.json
simcontext --inspect unreal-manifest.json new-unreal-report.html
```

The first command writes portable manifest JSON to stdout; the second
shows exact reference evidence plus selected graph validity. Exit 2
means selected hard graph blockers; exit 1 means invalid input.
The owner supplies the engine version, type labels, project config and
policy, not measured runtime facts. Only explicitly reviewed ASCII
long package names under /Game are selected, up to 32 packages.
The importer does not resolve the names as filesystem paths. Package
name identity is case-insensitive and hashed to a resource ID; a
rename is remove/add, **not** a stable GUID match.

Only hard /Game references enter the manifest graph. An omitted hard
/Game package remains a missing prerequisite. Soft references and
references outside /Game (for example /Engine, /Script, plugin mounts)
are retained in the separate evidence report, not treated as errors
or hidden graph prerequisites. A valid graph describes this selected
scope only, not completeness of the engine or project. Hard/soft
references may overlap and are preserved separately. Hard references
are bounded at 10, soft at 32 per package; duplicates within each
category and arbitrary object paths/asset bodies are refused.

## Next milestones, not yet implemented

1. Author a minimal Unreal 5 project with map, data asset, blueprint,
   hard and soft package references and a decoy. Obtain the official
   Editor and required plugin through normal authorised access.
2. Validate capture against the engine registry in a selected clean
   project, without blind package discovery or loading arbitrary objects.
3. Compare known-answer native package evidence with this importer,
   including omissions, rename semantics and external dependencies.
4. Add explicit file fingerprints and reviewed C++/Blueprint navigation
   only where separately supported. Do not confuse a C++ text index
   with compiled semantics or a Blueprint graph.
