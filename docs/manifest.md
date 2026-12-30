# Project export v1
A manifest is a small UTF-8 JSON file chosen explicitly by the user at startup. It describes the subset of their project that an assistant is allowed to receive; it is neither an executable script nor a conventional full game server config.

Fields:
- `manifestVersion: 1`; `project` with stable lowercase ID, name, SDK version, and `example` (true for fixtures, false for a genuinely reviewed project export).
- `resources`: up to 32 unique IDs, supported kinds, descriptions (200 chars), versions, and up to eight dependency IDs per resource. Missing/cyclic deps remain visible for diagnosis rather than being silently dropped. A duplicate *resource ID* is rejected as an ambiguous structure.
- `documentation`: up to 64 intentionally approved excerpts; title, language, unique ID within each language, max 800 chars per excerpt. No path or URL is fetched. NFC search preserves meaningful accents. Language must be selected explicitly; no automatic translation or linear guessing.
- `config`: optional-within-object project name, tickRate, maxPlayers and selected resource IDs. Validation checks the declared project policy and dependency selection, not runtime limits.
- `policy`: operator-selected inclusive integer min/max per numeric config field. The sample ranges do not claim any actual game engine's limits.

The generated [JSON Schema](../schemas/project-manifest.v1.json) covers the structural rules. Runtime validation additionally checks uniqueness, range ordering and forbidden control characters; JSON Schema alone does not replace the runtime validator. Sample: [Harbor](../examples/harbor-project.json). Do not put credentials, private logs, personal information, proprietary file contents or production endpoints into this export. All supplied resource descriptions and docs may be returned to the host. Review its data policy.

`snapshotId` hashes the serialized, validated manifest in schema field order (not the raw file bytes or a digital signature). Formatting changes alone do not change it; meaningful value and array-order changes do. The adapter checks its content identity and copies the validated snapshot. A subsequent disk change is not picked up unless explicitly restarted.
