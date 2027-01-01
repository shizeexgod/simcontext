# Notices

SimContext uses the official Model Context Protocol TypeScript SDK (`@modelcontextprotocol/server` and client) and Zod. Exact versions and integrity hashes are recorded in `package-lock.json`.

This project is a rebranded and cleaned public release of an earlier private prototype. No commercial game code, proprietary assets, customer data, or secrets are included.

Dependencies are third-party open-source packages under their respective licenses. The optional C# syntax capture frontend uses Microsoft’s MIT-licensed [vscode-tree-sitter-wasm](https://github.com/microsoft/vscode-tree-sitter-wasm) 0.3.1 and its packaged Tree-sitter C# grammar; the optional parser is not vendored or included in the SimContext archive.

The optional Unity text capture frontend uses the ISC-licensed [yaml](https://github.com/eemeli/yaml) 2.8.3 parser. It is not vendored and is not required for normal portable imports or MCP lookup.
