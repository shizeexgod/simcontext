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

## Opt-in Editor collector source candidate

`examples/unreal-reviewed/capture_selected_packages.py` is a small
explicitly callable Python module, not a native plugin installation or
auto-running script. It is based on the documented Unreal Python Asset
Registry APIs and has passed injected-registry contract checks including
a real CLI round-trip. It has **not** been run inside Unreal Editor.

In an already authorized, trusted UE 5 project with the official Python
Editor Script plugin enabled, first save the selected assets, wait for
registry gathering to finish and review a copy of
`examples/unreal-reviewed/selection.json`. Replace the synthetic package
names and owner labels with your own explicit package selection and the
exact expected installed engine version. Do not use the synthetic file
as if it were a native project.

Manually import the trusted collector module from the Python Editor
console and call its function with absolute local canonical paths:

```python
import importlib.util
spec = importlib.util.spec_from_file_location(
    "simcontext_capture", r"/absolute/path/capture_selected_packages.py")
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)
collector.capture_selected_packages(
    r"/absolute/path/selection.json", r"/absolute/path/new-export.json")
```

Then run `simcontext --check-unreal-export new-export.json` and review
the evidence. This output is still owner-reviewed rather than certified
native evidence. The collector checks the version returned by
SystemLibrary, only asks for explicitly selected on-disk Asset Registry
package records, and makes separate hard/soft dependency calls. It
does not load assets, call a scan API or launch a process. Only the
new requested JSON is written; it refuses an existing output. It
queries both game and editor-only package categories, excluding
searchable and management references. Registry loading checks are
conservative, not a write lock or atomic snapshot. Null dependency
results, over-limit records or absent packages fail instead of being
silently interpreted as empty. Labels are owner-provided, not
inferred Blueprint/C++ semantics. An actual native run may reveal
version-dependent bindings or reference semantics needing adjustment.

Development check (Python 3 + Node, from checkout):
```sh
npm run build
python3 -B tests/unreal-collector.test.py
```
This exercises a deliberately injected registry fixture, not Unreal
Editor. Linux package CI runs the same check; the native milestone
still requires an actual authorized Editor installation and known
answer authored assets.
