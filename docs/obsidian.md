# Obsidian

SimContext exports a snapshot as a ready-to-open Obsidian vault: notes, graph, canvas, and optional Dataview queries.

```sh
node dist/cli/index.js --obsidian examples/harbor-project.json ./vault
```

In Obsidian: **Open folder as vault** → select `./vault`.

## What you get

| Path | Purpose |
|------|---------|
| `SimContext.md` | Index, load order, embedded Mermaid graph, Dataview examples |
| `Resource Graph.canvas` | Load-order layers (groups) and dependency edges |
| `Impact Map.canvas` | Top resources by downstream count, edges labeled affects |
| `resources/<id>.md` | Note per resource: deps, impact, local Mermaid, docs |
| `kinds/<kind>.md` | Index grouped by kind (server-script, client-ui, …) |
| `Queries.md` | Dataview starters (roots, most connected) |
| `Agent Guide.md` | How an agent should combine the vault with MCP tools |
| `.obsidian/graph.json` | Graph view color groups by kind, arrows on |
| `.obsidian/snippets/simcontext.css` | Light styling for resource notes |

## Graph view

Every resource note is linked from the index and to its dependencies via wikilinks. Open **Graph view** (Ctrl/Cmd+G). Color groups:

- server-script, client-ui, shared, service, configuration, asset

Arrows show link direction.

## Canvas

Open `Resource Graph.canvas`. Resources are grouped into load-order layers (Layer 0 = roots). Edges point from prerequisite to consumer.

Open `Impact Map.canvas` to see which resources have the largest blast radius. Each column is one resource and the notes it affects.

## Dataview (optional)

Install the Dataview community plugin to use the query blocks in `SimContext.md` and `Queries.md`. Frontmatter on each resource includes `kind`, `version`, `depends_on`, and `affects`.

## Notes

- Static export. No live sync, no required plugin.
- Use a **new or empty dedicated folder**. Export refuses any nonempty destination (including existing vault settings or hidden files) and symbolic-link destinations. It never intentionally merges with an existing vault.
- To regenerate, export to a different folder. Review and copy individual notes manually if needed; do not copy the generated `.obsidian/` configuration into a personal vault. The export is not a live memory store.
