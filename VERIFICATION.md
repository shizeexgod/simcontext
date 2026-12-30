# 0.2.0 verification — 2026-12-30
- Scope: private advanced preview, same standalone SDK as 0.1; added deliberately selected local JSON export alongside original demo. No SimContext commercial code or existing checkout changed.
- Node 24.24.0, npm 11.21.3, official MCP server/client 2.6.0, Zod 4.6.7, TypeScript 5.9.3, exact dependency lock.
- `npm test`: 21/21 passed, including input/schema boundary tests, bounded file selection, snapshot identity, config and graph defects, NFC Vietnamese search, and real MCP subprocess calls for all seven tools in both modes under auto and legacy negotiation.
- `npm run typecheck`: passed. `npm run schema:check`: passed.
- `npm run test:package`: exact 30-file manifest matched; package installed outside source directory, 14/14 installed-artifact tests passed including both adapter modes, CLI validation and official protocol negotiation.
- The example Harbor JSON is a controlled fixture, not a live game deployment, real customer project or commercial SimContext adapter. Local metadata is read from an explicitly selected file. No actual Claude Code/Codex UI, real player test, macOS/Windows or live SimContext verification. No external publication, public license or user adoption claims.
- The package is private and remains UNLICENSED pending rights/owner review. Next: real authorized project export (without private data), actual host configuration verification, second independent integration, and public candidate review. Do not publish until approved.
