# Independent C# syntax review: Godot Multiplayer Pong

This example uses the MIT [Godot demo Multiplayer Pong C# project](https://github.com/godotengine/godot-demo-projects/tree/6ad6167e0577fe3622c18546138f456b107ce93c/mono/multiplayer_pong)
at pinned commit `6ad6167e0577fe3622c18546138f456b107ce93c`.
[Upstream license](https://github.com/godotengine/godot-demo-projects/blob/6ad6167e0577fe3622c18546138f456b107ce93c/LICENSE.md).
No upstream C# body or game assets are distributed here; the bundled
manifest/selection is independently reviewed metadata. No upstream
maintainer endorsement or independent tester/adoption is implied.

## Try the actual portable index without the optional parser

The package includes the exact reviewed static artifacts from the local
C# syntax capture. Its manifest uses illustrative settings and one
reviewer-declared type reference (Pong → Paddle), not engine or
runtime dependency discovery. Unselected relationships are not proven absent.

In the package or repository directory, after building/installation:

```sh
simcontext --search-source examples/csharp-pong-review/manifest.json examples/csharp-pong-review/inventory.json examples/csharp-pong-review/index.json Ball.ResetBall
simcontext --search-source examples/csharp-pong-review/manifest.json examples/csharp-pong-review/inventory.json examples/csharp-pong-review/index.json _Ready
```

The exact four selected source blobs produced 54 declarations (11 Ball,
19 Lobby, 11 Paddle, 13 Pong). `Ball.ResetBall` is a private named
method at physical lines 90–96, including the declaration attribute line;
`_Ready` finds all four override declarations. The index records
`indexVersion:2`, `parserVersion:"csharp-wasm-0.3.1"`, reviewed byte
fingerprints and the exact index ID
`sha256:f4900f7e1cb9a8137f4c69c917bf3e63dc057e28575d0d35d3014ae7a15016ad`.
It is a syntax-level static index, not C# compilation/type/reference
analysis or live engine evidence.

## Reproduce the capture

Download and review just these source files from the pinned demo and
retain its license in a disposable canonical local directory:

| File | Git blob SHA-1 |
|---|---|
| `logic/Ball.cs` | `7d1e575e670126f3becf6a7c49a32460cdf70eb6` |
| `logic/Lobby.cs` | `f054fa25534f1c4b47b435aa461ff93945f490ee` |
| `logic/Paddle.cs` | `dd3f571cb7da14b0b797284d0394f13280273d4d` |
| `logic/Pong.cs` | `bad7dbd85decac46b9a4da18b78518e126d3b726` |

Use `git hash-object` to compare exact Git blob hashes. No project restore,
game run, external service or C# code execution is required.

Install the explicit optional C# parser as described in
[source navigation](source-navigation.md), then from your isolated consumer:

```sh
simcontext --capture-source /abs/manifest.json /abs/pong-slice /abs/source-files.json > /abs/new-inventory.json
simcontext --index-source /abs/manifest.json /abs/pong-slice /abs/new-inventory.json > /abs/new-index.json
simcontext --search-source /abs/manifest.json /abs/new-inventory.json /abs/new-index.json Ball.ResetBall
```

Use the bundled manifest and reviewed selection, fresh output filenames,
and exact canonical paths. The independent local proof used the real
pinned WASM C# grammar, exact four blob hashes and no engine startup.
The portable index can be searched or provided to read-only MCP without
these source files or the optional parser. This does not establish actual
Unity Editor integration or AI host token savings.

## Task brief known-answer gate

This recipe combines the pinned four C# scripts' reviewed metadata with the
authored Harbor core fixture. The extra Pong-to-core link in `task-plan.json`
is explicitly illustrative; the Pong-to-Paddle relationship is based on the
reviewed type reference. No additional upstream sources are included.

From the checkout root (or the installed package directory):

```sh
simcontext --export-workspace-bundle examples/csharp-pong-review/task-plan.json pong.bundle.json game examples/csharp-pong-review/manifest.json core examples/workspace-map/core.json --module-source game examples/csharp-pong-review/inventory.json examples/csharp-pong-review/index.json
simcontext --evaluate-workspace-task-brief pong.bundle.json examples/csharp-pong-review/task-cases.json
```

Pinned bundle: `sha256:e5a515e803a6fe294e97ce17da09325e86432644e6c9cd2f5d89ea03e5992afe`.
The independent C# slices supply the Ball.ResetBall and Ball/Paddle/Pong/Lobby
_Ready declaration spans; the authored case suite covers prerequisite
filtering, excluded Lobby, and graph-only impact. The initial local run
retained all 11 required rows over all four cases, with 1,522 cl100k_base
tokens versus 3,545 for the corresponding bounded API report serializations
(57% fewer). A deliberate one-line declaration expectation mismatch fails
one case; an insufficient budget also fails. This comparison is local
metadata projection only; it is not an actual Claude/Codex token or
quality benchmark.

## Paired external host trial

The [host suite](../examples/csharp-pong-review/host-evaluation-suite.json) freezes four independent navigation/source-verification tasks with two counterbalanced trials each. The objective answers were reviewed against the pinned upstream source; one task requires checking the method body rather than using declaration metadata alone. See [paired host evaluation](host-evaluation.md). Actual model-host runs remain pending.
