# SimContext Editor Bridge (preview)

This local Unity 6 package contains only the reviewed selected-asset capture
window. The package format and C# syntax are tested offline; native Editor
compilation, import, and UI behavior have not yet been verified.

In a reviewed/disposable Unity 6 project, open Package Manager and choose
**Add package from disk**, then select this folder's `package.json`. Keep
the package outside the project or use an embedded copy in `Packages/`.
Do not also copy the bridge script into `Assets/`: remove the earlier
manual installation from a disposable copy before testing the package.
The package is Editor-only; it does not add runtime scripts or dependencies.

Select 1–32 assets in the Project window, then open
**Tools → SimContext → Review selected assets**. Review the preview and save
to a new JSON file outside the project. The CLI preparation step is separate:

```sh
simcontext --prepare-unity-editor-context /canonical/project capture.json /canonical/new-context
```

Install the pinned optional YAML parser 2.8.3 in the same local Node consumer
as SimContext before using guarded preparation. Optional `--index` requires
the pinned C# parser as well. No external service is contacted and no MCP
host is configured by the Editor bridge. Review the local MCP preview before
using it; it contains absolute paths. See the full Unity bridge guide in the
SimContext repository for limitations and opt-in native acceptance procedures.

[Local package installation](https://docs.unity3d.com/6000.0/Documentation/Manual/upm-ui-local.html) ·
[SimContext](https://github.com/shizeexgod/simcontext)
