#!/usr/bin/env node
/**
 * Explicit Unity-style exporter.
 * Emits a reviewed asset/ScriptableObject list. Does not open the Unity Editor
 * or scan the Assets folder.
 */
import { writeFileSync } from 'node:fs';
import { assets, documentation, projectMeta } from './assets.js';

const manifest = {
  manifestVersion: 1,
  project: projectMeta,
  resources: assets,
  documentation,
  config: {
    name: 'dev',
    tickRate: 20,
    maxPlayers: 16,
    resources: assets.map(a => a.id),
  },
  policy: {
    tickRate: { min: 10, max: 60 },
    maxPlayers: { min: 1, max: 64 },
  },
};

const out = process.argv[2] ?? 'context.json';
writeFileSync(out, JSON.stringify(manifest, null, 2), 'utf8');
console.log(`Wrote ${out} (${assets.length} assets, Unity-style example)`);
