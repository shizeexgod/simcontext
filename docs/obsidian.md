# Obsidian

SimContext can export a snapshot as an Obsidian vault.

```sh
node dist/cli/index.js --obsidian examples/harbor-project.json ./vault
```

Then in Obsidian: **Open folder as vault** and select `./vault`.

What you get:

- `SimContext.md` — project index, load order, resource list
- `resources/<id>.md` — one note per resource
- Wikilinks for dependencies and impact (`[[core]]`)
- Tags: `simcontext`, `resource`, and the resource kind

Graph view in Obsidian shows the dependency network. This is a static export. It does not sync live and does not require an Obsidian plugin.

You can also drop the generated folder into an existing vault.
