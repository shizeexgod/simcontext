# An independent Godot project: review a Multiplayer Bomber lobby change

This exercise uses a small part of the Godot Foundation
[Multiplayer Bomber demo](https://github.com/godotengine/godot-demo-projects/tree/6ad6167e0577fe3622c18546138f456b107ce93c/networking/multiplayer_bomber)
at commit `6ad6167e0577fe3622c18546138f456b107ce93c`, under its
[MIT license](https://github.com/godotengine/godot-demo-projects/blob/6ad6167e0577fe3622c18546138f456b107ce93c/LICENSE.md).
No upstream game/scripts are distributed in SimContext. The selection, reviewed
metadata, and case suite are independently authored; the upstream maintainers
did not author or endorse this exercise.

The selected three-resource slice demonstrates a static dependency graph
from an actual external project instead of another invented game fixture.
The lobby scene references a script, and that script references the game-state
autoload. Native Godot reports the first edge; the local reviewer declares the
second after inspecting the script and project configuration. The script
runtime loads of `world.tscn` and `player.tscn` are **outside this slice**.
An explicit empty array for game-state means no selected dependency declared,
not that there are no other dependencies.

## Review and export

Install the [verified development package](verified-package.md) in an empty test
directory, or use a local source build. Download the pinned upstream source
from GitHub, check its license and review the files before running anything.
Use a disposable, canonical local directory containing the exact following
files from the demo:

| File | Git blob SHA-1 |
|---|---|
| `project.godot` | `d11ddbdefdd7b591687c19cabb7c24d2121aea43` |
| `lobby.tscn` | `d78941bccad751c72fc24b328b505163f6736419` |
| `lobby.gd` | `a31c94f8ee6bd83ed599a6d3d796b5af15441dd3` |
| `lobby.gd.uid` | `b9ffe32fd8f266c97df832453ffd2c6a7fec5fae` |
| `gamestate.gd` | `b1143b9f4db0fbc2634051a56b6f15942837ea6e` |
| `gamestate.gd.uid` | `5f5a7cead72f0d965df3b11207c53196efc38ca8` |

Include the upstream license in the disposable copy. Verify file Git blob
hashes using `git hash-object` (not a bare SHA-1 of file bytes). There is no
need to start the actual project, open a game server, or install its plugins.
The trusted local Godot binary in this experiment was Linux 4.8 stable
`4.8.stable.official.6b1d9928d`. The packaged exporter runs its own fixed
metadata MainLoop, but is not a sandbox; only use trusted reviewed inputs.

Use the bundled `examples/godot-native/bomber-review-selection.json`.
The illustrative tick rate, player limit, and policy are **not** assertions
about Bomber runtime settings. Choose a new output directory outside the
input root. In your empty package consumer, with absolute paths:

```sh
npm exec --offline -- simcontext --export-godot /abs/bomber-slice /abs/bomber-review-selection.json /abs/output/context.json > /abs/output/provenance.json
npm exec --offline -- simcontext --check-manifest /abs/output/context.json
npm exec --offline -- simcontext --inspect /abs/output/context.json /abs/output/review.html
npm exec --offline -- simcontext --evaluate-context /abs/output/context.json /abs/bomber-cases.json --text
```

For `bomber-cases.json` use the bundled
[known-answer suite](../examples/context-evaluation/bomber-cases.json).
The independently reviewed selector expectations are not generated from
selector output. The two lobby cases require both prerequisites and the
one reviewed document under a three-resource budget; the one-resource
game-state case excludes the upstream dependents.

## Verified results

The exact source-file hashes above matched the inspected copy. Installed
SimContext 0.15.0, from the archive that passed its package tests, produced:

- `lobby → lobby-script`: engine external-dependency metadata.
- `lobby-script → game-state`: explicitly reviewer-declared script edge.
- Valid graph; exact order `game-state, lobby-script, lobby`.
- Manifest snapshot `sha256:70b82fd0284c2d3bd5c47c290fb51cd129aa3f7264af1ad1d06c050d6cf677aa`.
- Known-answer cases: 3/3 passed. The lobby projection was 555 bytes and
  113 `cl100k_base` tokens for both ranking methods; the one-resource
  game-state projection was 349 bytes and 69 tokens. This measures JSON
  projection only, not actual model or host token usage.

The exact [manifest](../examples/context-evaluation/bomber-context.json)
and [separate provenance report](../examples/context-evaluation/bomber-provenance.json)
are available for running the same static CLI/evaluation **without Godot**.
They describe this small reviewed slice only.

For an omission control, make a copy of the selection and remove the
`lobby-script` entry while retaining the scene. The exporter must reject
the unapproved engine dependency without producing an output file.

For a revision control, create a second disposable copy of the slice and
remove just the lobby scene's external script-resource declaration and the
corresponding script assignment; leave the script files and reviewed
selection unchanged. Re-export to a new JSON file, then compare:

```sh
npm exec --offline -- simcontext --diff /abs/output/context.json /abs/output/changed-context.json
npm exec --offline -- simcontext --compare-context /abs/output/context.json /abs/output/changed-context.json /abs/bomber-cases.json --text
```

Actual native re-export had snapshot
`sha256:d26d199589acd8d55e0d5d19594fac1bbf899318e58fc2bbf3aaed7347b60b09`.
The diff reported the exact removed `lobby → lobby-script` edge, and the
quality gate returned exit 2 with 1/3 cases passing, both lobby cases
regressing on prerequisite ground truth despite slightly smaller projections.
The original source copy was not modified.

Finally, move the manifest and provenance to a different folder. The
Inspector works there. A separate official MCP stdio client starting
SimContext with just the relocated manifest returned direct dependent
`lobby-script` and transitive dependent `lobby` for `analyze_impact`
on `game-state`, after the available source paths were moved aside. No
editor, project filesystem access via MCP, gameplay, external service,
actual Claude/Codex host, or independent tester/adoption is claimed.

The standard source and installed-package tests replay the exact static
metadata fixture and independent cases; they do not download or run the
upstream game in CI. The native verification above is a separate local
exercise.

## Native preparation and startup freshness proof

The same six exact public demo Git blobs and MIT license were independently
rechecked for the one-step preparation on local Godot 4.8
`4.8.stable.official.6b1d9928d`. It returned the same reviewed snapshot
`sha256:70b82fd0284c2d3bd5c47c290fb51cd129aa3f7264af1ad1d06c050d6cf677aa`
and [four-file inventory](../examples/godot-native/bomber-prepared/inventory.json)
`sha256:92386b63fbaa0928c5a7657d9bbe45c7f11643594c0e80697e5e2ba0eb08f3ac`.
The exact [file selection](../examples/godot-native/bomber-prepared/source-files.json)
and [preparation report](../examples/godot-native/bomber-prepared/preparation.json)
are included without upstream source. The two UID companion files were
present in the reviewed source copy but not fingerprinted by this narrower
prepared selection; this is not complete project/runtime coverage.

The official MCP stdio client launched through the generic guarded config,
reported valid graph and load order game-state, lobby-script, lobby. A
single added newline to lobby.gd in a disposable separate copy refused
the old guarded startup, while no original file was changed. This was a
real local engine metadata capture and protocol test, not model-host or
gameplay execution.

```sh
simcontext --prepare-godot-context /canonical/bomber-slice bomber-review-selection.json /absolute/new-context
simcontext --guarded-manifest-host-config /canonical/bomber-slice /absolute/new-context/manifest.json /absolute/new-context/inventory.json
```

For reproducing the pinned guard without exporting again, provide the exact
original source slice, the bundled context-evaluation/bomber-context.json
manifest and the prepared inventory above. No source is read after MCP
startup.
