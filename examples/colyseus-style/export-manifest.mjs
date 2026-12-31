#!/usr/bin/env node
/**
 * Explicit Colyseus-style exporter.
 * Emits only the reviewed room registry. Does not start a Colyseus server
 * or scan node_modules.
 */
import { writeFileSync } from 'node:fs';
import { rooms, documentation, projectMeta } from './rooms.js';

const manifest = {
  manifestVersion: 1,
  project: projectMeta,
  resources: rooms,
  documentation,
  config: {
    name: 'dev',
    tickRate: 20,
    maxPlayers: 16,
    resources: rooms.map(r => r.id),
  },
  policy: {
    tickRate: { min: 10, max: 60 },
    maxPlayers: { min: 1, max: 64 },
  },
};

const out = process.argv[2] ?? 'context.json';
writeFileSync(out, JSON.stringify(manifest, null, 2), 'utf8');
console.log(`Wrote ${out} (${rooms.length} rooms, Colyseus-style example)`);
