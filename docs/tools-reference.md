# Tool reference (contract v0.2.0)
All seven are read-only, bounded and work against the chosen snapshot. Fields not listed are rejected. Results carry source, example, contractVersion, snapshotId and data. Source is synthetic-demo or local-manifest. An example flag identifies fixture data even when loaded from disk. Errors are generic and do not echo raw inputs.

| Method | Example arguments |
|---|---|
| get_project_info | {} |
| search_sdk_docs | {"query":"inventory","language":"en","limit":3} |
| inspect_resource | {"resourceId":"jobs"} |
| validate_project_config | {"config":{"name":"example","tickRate":20,"maxPlayers":32,"resources":["core","inventory","jobs","hud"]}} |
| get_dev_status | {} |
| get_diagnostics | {"level":"error","limit":5} |
| analyze_resource_graph | {} |

When config is omitted, validate the selected snapshot config; an explicitly supplied empty config reports missing fields. In the graph result `valid` means no missing edges, duplicate declared edges or cycles. `loadOrder` is a deterministic partial topological order, not instructions to start anything; `blocked` includes cyclic, missing-dependency and downstream resources. Duplicate edges are reported and deduplicated for ordering. `cycles` contains strongly connected components, not a traversal path. Independent loadable resources appear even when another part of the graph is invalid. An invalid graph is not a runtime failure. Diagnostics are derived from current static checks, `timestamp:null`, `live:false`. No live logs or player counts are returned.
