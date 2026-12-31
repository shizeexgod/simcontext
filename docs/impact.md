# Impact analysis

`analyzeImpact(resources, changedId)` returns resources that depend on `changedId`, directly and transitively.

Dependency edges point from consumer to prerequisite. Changing a prerequisite can affect its consumers.

```js
import { analyzeImpact, parseManifest } from 'simcontext';
import { readFileSync } from 'node:fs';

const snap = parseManifest(readFileSync('context.json'));
const impact = analyzeImpact(snap.manifest.resources, 'core');
console.log(impact.allAffected);
```

This is a pure function over the reviewed manifest. It does not modify anything and does not contact a server.

Not yet exposed as an MCP tool. Can be added later as a read-only tool if useful.
