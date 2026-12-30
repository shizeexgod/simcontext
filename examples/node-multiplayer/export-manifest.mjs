#!/usr/bin/env node
/**
 * Explicit exporter for the node-multiplayer example.
 * Run by the project owner. Does not scan the filesystem or open a server.
 * Output is a reviewed JSON manifest suitable for SimContext.
 */
import { writeFileSync } from 'node:fs';
import { resources, documentation, projectMeta } from './resources.js';

const manifest = {
  manifestVersion: 1,
  project: projectMeta,
  resources,
  documentation,
  config: {
    name: 'dev',
    tickRate: 20,
    maxPlayers: 16,
    resources: resources.map(r => r.id),
  },
  policy: {
    tickRate: { min: 10, max: 60 },
    maxPlayers: { min: 1, max: 64 },
  },
};

const out = process.argv[2] ?? 'context.json';
writeFileSync(out, JSON.stringify(manifest, null, 2), 'utf8');
console.log(`Wrote ${out} (${resources.length} resources)`);
