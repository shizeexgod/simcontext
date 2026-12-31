# Colyseus-style exporter example

Explicit room registry → SimContext manifest.

```sh
node examples/colyseus-style/export-manifest.mjs /tmp/colyseus-context.json
node dist/cli/index.js --check-manifest /tmp/colyseus-context.json
node dist/cli/index.js --inspect /tmp/colyseus-context.json
```

In a real Colyseus project, generate the list from your room classes or a reviewed config. Do not let the MCP process import your server or walk `node_modules`.
